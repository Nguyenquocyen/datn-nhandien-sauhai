"""Service chạy nhận diện sâu hại bằng YOLO."""

from __future__ import annotations

import os
import uuid
import base64
from collections import Counter
from io import BytesIO
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image
import torch  # Đã thêm: Thư viện lõi để quản lý GPU

DEFAULT_MODEL_PATH = Path(__file__).resolve().parents[1] / "models" / "best.pt"


class YoloService:
    """Nạp mô hình YOLO và xử lý ảnh nhận diện sâu hại."""

    DEFAULT_MODEL_PATH = DEFAULT_MODEL_PATH
    MAX_IMAGE_BYTES = 5 * 1024 * 1024
    INFERENCE_IMAGE_SIZE = 640
    ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
    CLASS_NAMES_BY_ID = {
        0: "rice_leaf_roller",
        1: "brown_planthopper",
        2: "asiatic_rice_borer",
        3: "rice_leaf_caterpillar",
        4: "rice_gall_midge",
    }
    LABEL_ALIASES = {
        "rice_leaf_roller": "rice_leaf_roller",
        "rice_leaf_folder": "rice_leaf_roller",
        "cnaphalocrocis_medinalis": "rice_leaf_roller",
        "rice_leaf_caterpillar": "rice_leaf_caterpillar",
        "marasmia_patnalis": "rice_leaf_caterpillar",
        "parnara_guttata": "rice_leaf_caterpillar",
        "asiatic_rice_borer": "asiatic_rice_borer",
        "chilo_suppressalis": "asiatic_rice_borer",
        "striped_stem_borer": "asiatic_rice_borer",
        "rice_gall_midge": "rice_gall_midge",
        "orseolia_oryzae": "rice_gall_midge",
        "brown_planthopper": "brown_planthopper",
        "brown_plant_hopper": "brown_planthopper",
        "nilaparvata_lugens": "brown_planthopper",
    }
    DISPLAY_NAMES = {
        "rice_leaf_roller": "Sâu cuốn lá nhỏ",
        "brown_planthopper": "Rầy nâu",
        "asiatic_rice_borer": "Sâu đục thân 5 vạch",
        "rice_leaf_caterpillar": "Sâu cuốn lá lớn",
        "rice_gall_midge": "Muỗi hành / Sâu năn",
    }
    BOX_COLORS = {
        0: (44, 160, 44),
        1: (0, 165, 255),
        2: (255, 144, 30),
        3: (180, 105, 255),
        4: (255, 191, 0),
    }

    @classmethod
    def normalize_yolo_label(cls, raw_label: str) -> str:
        """Quy đổi tên/mã lớp model về MaLopYOLO chuẩn của database."""
        normalized = str(raw_label).strip().casefold().replace(" ", "_")
        return cls.LABEL_ALIASES.get(normalized, normalized)

    def __init__(
        self,
        model_path: str | Path | None = None,
        results_dir: str | Path | None = None,
        confidence: float = 0.40,
    ) -> None:
        if not 0.0 <= confidence <= 1.0:
            raise ValueError("confidence phải nằm trong khoảng từ 0 đến 1.")

        self.project_root = Path(__file__).resolve().parents[2]
        self.results_dir = Path(results_dir or self.project_root / "Code" / "static" / "results")
        self.model_path = self._resolve_model_path(model_path)
        self.confidence = confidence

        # Đã thêm: Kiểm tra và thiết lập thiết bị chạy AI (GPU RTX 3050 nếu có)
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        print(f"🚀 [YOLO] Khởi động AI... Đang chạy trên thiết bị: {self.device.upper()}")

        try:
            from ultralytics import YOLO
        except ImportError as exc:
            raise RuntimeError(
                "Chưa cài thư viện ultralytics. Hãy chạy: pip install ultralytics"
            ) from exc

        # Đã thêm: Nạp model thẳng vào GPU để tiết kiệm thời gian truyền dữ liệu
        self.model = YOLO(str(self.model_path)).to(self.device)

    def predict_single(self, image_bytes: bytes) -> dict[str, Any]:
        """Infer in memory and return detections plus an in-memory annotation."""
        image = self._decode_image(image_bytes)
        height, width = image.shape[:2]
        predictions = self._infer(image)
        prediction = predictions[0]
        detections = self._extract_detections(prediction, width, height)
        annotated = self.draw_boxes_from_coords(image.copy(), detections)
        success, encoded = cv2.imencode(".jpg", annotated)
        if not success:
            raise RuntimeError("Không thể mã hóa ảnh kết quả.")
        return {
            "detections": detections,
            "image_width": width,
            "image_height": height,
            "annotated_image_base64": base64.b64encode(encoded.tobytes()).decode("ascii"),
        }

    @classmethod
    def draw_boxes_from_coords(
        cls, image_bgr: np.ndarray, detections: list[dict[str, Any]]
    ) -> np.ndarray:
        """Draw validated detection coordinates without rerunning the model."""
        width = image_bgr.shape[1]
        thickness = max(1, round(width / 400))
        font_scale = max(0.35, width / 1600)
        for detection in detections:
            class_id = int(detection["class_id"])
            x1, y1, x2, y2 = (int(round(value)) for value in detection["bbox"])
            color = cls.BOX_COLORS[class_id]
            cv2.rectangle(image_bgr, (x1, y1), (x2, y2), color, thickness)
            label = (
                f'{cls.DISPLAY_NAMES[cls.CLASS_NAMES_BY_ID[class_id]]} '
                f'{float(detection["confidence"]):.2f}'
            )
            text_y = max(0, y1 - max(4, round(8 * font_scale)))
            cv2.putText(
                image_bgr,
                label,
                (x1, text_y),
                cv2.FONT_HERSHEY_SIMPLEX,
                font_scale,
                color,
                thickness,
                cv2.LINE_AA,
            )
        return image_bgr

    def predict(self, image_bytes: bytes) -> dict[str, Any]:
        """Nhận diện ảnh bytes và trả về payload có thể lưu vào KetQuaAI_JSON."""
        image = self._decode_image(image_bytes)
        predictions = self._infer(image)
        prediction = predictions[0]
        objects = self._extract_objects(prediction)
        output_path = self._save_annotated_image(prediction)
        class_counts = dict(Counter(item["ma_lop_yolo"] for item in objects))

        return {
            "đường_dẫn_ảnh_kết_quả": self._relative_result_path(output_path),
            "danh_sách_đối_tượng": objects,
            "tổng_số_lượng_phát_hiện": len(objects),
            "số_lượng_theo_lớp": class_counts,
        }

    def _decode_image(self, image_bytes: bytes) -> np.ndarray:
        if not isinstance(image_bytes, bytes) or not image_bytes:
            raise ValueError("image_bytes phải là bytes của một ảnh không rỗng.")

        if len(image_bytes) > self.MAX_IMAGE_BYTES:
            raise ValueError("Ảnh tải lên không được vượt quá 5 MB.")

        try:
            image_file = Image.open(BytesIO(image_bytes))
            image_file.verify()
            image_format = image_file.format
            if image_format not in self.ALLOWED_FORMATS:
                raise ValueError("Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.")
            image = Image.open(BytesIO(image_bytes)).convert("RGB")
        except Exception as exc:
            if isinstance(exc, ValueError):
                raise
            raise ValueError(
                "Dữ liệu tải lên không phải ảnh JPEG, PNG hoặc WebP hợp lệ."
            ) from exc

        return cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2BGR)

    def _infer(self, image_bgr: np.ndarray) -> Any:
        try:
            predictions = self.model.predict(
                source=image_bgr,
                conf=self.confidence,
                imgsz=self.INFERENCE_IMAGE_SIZE,
                agnostic_nms=True,  # Chống vẽ đè 2 nhãn khác loài lên cùng 1 cá thể sâu
                device=self.device,  # Đã thêm: Ép luồng xử lý ảnh chạy qua GPU
                verbose=False,
            )
        except Exception as exc:
            raise RuntimeError("Không thể thực hiện suy luận YOLO.") from exc

        if not predictions:
            raise RuntimeError("Mô hình YOLO không trả về kết quả suy luận.")
        return predictions

    def _extract_detections(
        self, prediction: Any, image_width: int, image_height: int
    ) -> list[dict[str, Any]]:
        boxes = prediction.boxes
        if boxes is None:
            return []
        detections = []
        for coordinates, class_id, confidence in zip(
            boxes.xyxy.cpu().tolist(),
            boxes.cls.cpu().tolist(),
            boxes.conf.cpu().tolist(),
            strict=True,
        ):
            class_id = int(class_id)
            if class_id not in self.CLASS_NAMES_BY_ID:
                continue
            species = self.CLASS_NAMES_BY_ID[class_id]
            detections.append(
                {
                    "class_id": class_id,
                    "ma_lop_yolo": species,
                    "ten_tieng_viet": self.DISPLAY_NAMES[species],
                    "confidence": round(float(confidence), 6),
                    "bbox": [round(float(value), 2) for value in coordinates],
                    "image_width": image_width,
                    "image_height": image_height,
                }
            )
        return detections

    def _extract_objects(self, prediction: Any) -> list[dict[str, Any]]:
        boxes = prediction.boxes
        if boxes is None:
            return []

        names = prediction.names
        xyxy = boxes.xyxy.cpu().tolist()
        class_ids = boxes.cls.cpu().tolist()
        confidences = boxes.conf.cpu().tolist()

        objects: list[dict[str, Any]] = []
        for coordinates, class_id, score in zip(
            xyxy, class_ids, confidences, strict=True
        ):
            class_id_int = int(class_id)
            normalized_label = self.CLASS_NAMES_BY_ID.get(class_id_int)
            if normalized_label is None:
                continue
            raw_label = str(names[class_id_int])
            objects.append(
                {
                    "ma_lop_yolo": normalized_label,
                    "tên": self.DISPLAY_NAMES.get(normalized_label, raw_label),
                    "độ_tin_cậy": round(float(score), 6),
                    "tọa_độ": {
                        "x1": round(float(coordinates[0]), 2),
                        "y1": round(float(coordinates[1]), 2),
                        "x2": round(float(coordinates[2]), 2),
                        "y2": round(float(coordinates[3]), 2),
                    },
                }
            )
        return objects

    def _save_annotated_image(self, prediction: Any) -> Path:
        self.results_dir.mkdir(parents=True, exist_ok=True)
        filename = f"{uuid.uuid4().hex}.jpg"
        output_path = self.results_dir / filename
        prediction.names = {
            class_id: self.DISPLAY_NAMES.get(
                self.normalize_yolo_label(str(class_name)), str(class_name)
            )
            for class_id, class_name in prediction.names.items()
        }
        annotated_image = prediction.plot()
        Image.fromarray(annotated_image[:, :, ::-1]).save(output_path, format="JPEG")
        return output_path

    def _relative_result_path(self, output_path: Path) -> str:
        return output_path.relative_to(self.project_root).as_posix()

    def _resolve_model_path(self, model_path: str | Path | None) -> Path:
        configured_path = model_path or os.getenv("YOLO_MODEL_PATH")
        candidates = (
            [Path(configured_path)]
            if configured_path
            else [DEFAULT_MODEL_PATH]
        )

        for candidate in candidates:
            resolved = candidate.expanduser().resolve()
            if resolved.is_file():
                return resolved

        searched = ", ".join(str(path.expanduser().resolve()) for path in candidates)
        raise FileNotFoundError(
            f"Không tìm thấy file trọng số YOLO best.pt. Đã kiểm tra: {searched}"
        ) 