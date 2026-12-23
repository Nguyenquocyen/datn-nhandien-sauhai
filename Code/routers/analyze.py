"""API nhận diện ảnh và tính DSS."""

from __future__ import annotations

import logging
import math
import uuid
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from PIL import Image
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import (
    AHPHistory,
    CauHinhDSS,
    GiaiPhapSinhHoc,
    LichSuCanhTac,
    NguoiDung,
    PhienPhanTich,
    SauHai,
    SauHaiGiaiPhap,
)
from ..schemas import FinalizeSessionMetadata
from ..services.dss_service import DSSService
from ..services.yolo_service import YoloService
from ..security import get_current_user

router = APIRouter(tags=["analysis"])
_dss_service = DSSService()
_yolo_service: YoloService | None = None
logger = logging.getLogger(__name__)


class DSSRequest(BaseModel):
    ma_phien: int | None = None
    danh_sach_ma_sau_hai: list[int] | None = Field(default=None, min_length=1, max_length=5)
    ma_sau_hai: int | None = None
    ma_lop_yolo: str | None = Field(default=None, max_length=80)
    so_luong_theo_loai: dict[int, int] = Field(default_factory=dict)
    mat_do: int = Field(default=1, ge=1, le=3)
    nhiet_do: Decimal = Decimal("25")
    do_am: Decimal = Field(default=Decimal("70"), ge=0, le=100)
    giai_doan_lua: str = "de_nhanh"
    mua_vu: str = "dong_xuan"
    ma_tran_ahp: list[list[float]] | None = None
    ma_tran_so_sanh: list[list[float]] | None = None


class AHPRequest(BaseModel):
    comparisons: list[float] = Field(min_length=6, max_length=6)
    ma_lop_yolo: str = Field(min_length=1, max_length=80)


class KNNRequest(BaseModel):
    ma_lop_yolo: str = Field(min_length=1, max_length=80)
    nhiet_do: Decimal
    do_am: Decimal = Field(ge=0, le=100)
    mat_do: float = Field(ge=1, le=3)
    giai_doan_lua: str
    mua_vu: str


@router.post("/api/ahp")
def run_pairwise_ahp(
    payload: AHPRequest,
    db: Session = Depends(get_db),
    current_user: NguoiDung | None = Depends(get_current_user),
) -> dict[str, Any]:
    """Tính AHP theo sáu so sánh cặp và loài sâu AI đã nhận diện."""
    try:
        result = _dss_service.calculate_pairwise_ahp(
            payload.comparisons,
            payload.ma_lop_yolo,
            db,
        )
        if current_user is not None:
            db.add(
                AHPHistory(
                    MaNguoiDung=current_user.MaNguoiDung,
                    MaTranKetQua_JSON=result["matrix"],
                    GiaTriCR=result["cr"],
                )
            )
            db.commit()
        return {"status": "ok", "data": result}
    except HTTPException:
        db.rollback()
        raise
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/api/dss")
def run_dss(
    payload: DSSRequest,
    db: Session = Depends(get_db),
    current_user: NguoiDung | None = Depends(get_current_user),
) -> dict[str, Any]:
    """Run multi-species set cover, CSP, Saaty AHP and Gower KNN."""
    pest_ids = payload.danh_sach_ma_sau_hai or (
        [payload.ma_sau_hai] if payload.ma_sau_hai is not None else []
    )
    if not pest_ids and payload.ma_lop_yolo:
        pest = db.scalar(select(SauHai).where(SauHai.MaLopYOLO == payload.ma_lop_yolo))
        if pest is not None:
            pest_ids = [pest.MaSauHai]
    if not pest_ids:
        raise HTTPException(
            status_code=422,
            detail="Cần cung cấp danh_sach_ma_sau_hai hoặc ma_sau_hai.",
        )
    if any(value < 0 for value in payload.so_luong_theo_loai.values()):
        raise HTTPException(status_code=422, detail="Số lượng theo loài không được âm.")
    if any(int(pest_id) not in pest_ids for pest_id in payload.so_luong_theo_loai):
        raise HTTPException(status_code=422, detail="Số lượng chứa MaSauHai không thuộc phiên.")
    counts = {
        int(pest_id): int(payload.so_luong_theo_loai.get(pest_id, 0))
        for pest_id in pest_ids
    }
    if not payload.so_luong_theo_loai:
        counts = {pest_id: 1 for pest_id in pest_ids}
    config = db.scalar(select(CauHinhDSS).order_by(CauHinhDSS.MaCauHinh.desc()))
    pairwise_matrix = payload.ma_tran_ahp or payload.ma_tran_so_sanh
    if pairwise_matrix is None and config is not None:
        pairwise_matrix = config.MaTranSoSanh_JSON
    if pairwise_matrix is None:
        pairwise_matrix = _dss_service._default_matrix()

    owned_session = None
    if payload.ma_phien is not None and current_user is not None:
        owned_session = db.get(PhienPhanTich, payload.ma_phien)
        if owned_session is None or owned_session.MaNguoiDung != current_user.MaNguoiDung:
            raise HTTPException(status_code=404, detail="Không tìm thấy phiên phân tích.")

    try:
        dss_result = _dss_service.analyze_multi_pest(
            db,
            pest_ids,
            counts,
            {
                "mat_do": payload.mat_do,
                "nhiet_do": payload.nhiet_do,
                "do_am": payload.do_am,
                "giai_doan_lua": payload.giai_doan_lua,
                "mua_vu": payload.mua_vu,
            },
            pairwise_matrix,
        )
        if owned_session is not None and current_user is not None:
            owned_session.KetQuaDSS_JSON = dss_result
            db.add(
                AHPHistory(
                    MaNguoiDung=current_user.MaNguoiDung,
                    MaTranKetQua_JSON=dss_result["ma_tran_ahp"],
                    GiaTriCR=dss_result["cr_ahp"],
                )
            )
            db.commit()
        return {
            "status": "ok",
            "message": "Đã hoàn tất phân tích DSS đa sâu hại.",
            "data": dss_result,
        }
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception:
        db.rollback()
        logger.exception("Không thể hoàn tất DSS đa sâu hại.")
        raise


@router.post("/api/knn")
def run_knn(payload: KNNRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Tìm ba ca lịch sử gần nhất theo bối cảnh ruộng hiện tại."""
    historical_data = _find_history_with_context(db)
    results = _dss_service.find_similar_cases(
        {
            "GiaiDoanLua": payload.giai_doan_lua,
            "MuaVu": payload.mua_vu,
            "ma_lop_yolo": payload.ma_lop_yolo,
            "NhietDo": payload.nhiet_do,
            "DoAm": payload.do_am,
            "MatDo": payload.mat_do,
        },
        historical_data,
        top_k=3,
    )
    return {"status": "ok", "data": {"knn_results": results}}


def _find_history_with_context(db: Session) -> list[dict[str, Any]]:
    rows = db.execute(
        select(LichSuCanhTac, SauHai, GiaiPhapSinhHoc)
        .join(SauHai, SauHai.MaSauHai == LichSuCanhTac.MaSauHai)
        .outerjoin(
            GiaiPhapSinhHoc,
            GiaiPhapSinhHoc.MaGiaiPhap == LichSuCanhTac.MaGiaiPhapDaChon,
        )
    ).all()
    return [
        {
            "MaLichSu": history.MaLichSu,
            "MaSauHai": history.MaSauHai,
            "GiaiDoanLua": history.GiaiDoanLua,
            "MuaVu": history.MuaVu,
            "NhietDo": history.NhietDo,
            "DoAm": history.DoAm,
            "MatDo": history.MatDo,
            "MaGiaiPhapDaChon": history.MaGiaiPhapDaChon,
            "DiemHieuQua": history.DiemHieuQua,
            "NguonTrichDan": history.NguonTrichDan,
            "GhiChuTrichDan": history.GhiChuTrichDan,
            "KetQua": history.KetQua,
            "ma_lop_yolo": pest.MaLopYOLO,
            "ten_giai_phap": solution.TenGiaiPhap if solution else "Chưa ghi nhận",
        }
        for history, pest, solution in rows
    ]


def _get_yolo_service() -> YoloService:
    global _yolo_service
    if _yolo_service is None:
        try:
            _yolo_service = YoloService()
        except (FileNotFoundError, RuntimeError, ValueError) as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
    return _yolo_service


@router.post("/api/analyze/single")
def analyze_single(
    image: UploadFile = File(...),
) -> dict[str, Any]:
    """Run an in-memory detection; this endpoint never writes images or DB rows."""
    if image.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(
            status_code=400,
            detail="Ảnh không hợp lệ. Chỉ hỗ trợ JPEG, PNG hoặc WebP.",
        )
    image_bytes = image.file.read()
    if not image_bytes or len(image_bytes) > YoloService.MAX_IMAGE_BYTES:
        raise HTTPException(status_code=400, detail="Ảnh rỗng hoặc vượt quá 5 MB.")
    try:
        try:
            with Image.open(BytesIO(image_bytes)) as image_file:
                actual_format = image_file.format
        except Exception as exc:
            raise ValueError("Dữ liệu tải lên không phải ảnh hợp lệ.") from exc
        expected_format = {
            "image/jpeg": "JPEG",
            "image/png": "PNG",
            "image/webp": "WEBP",
        }[image.content_type]
        if actual_format != expected_format:
            raise ValueError("MIME không khớp với định dạng ảnh thực tế.")
        result = _get_yolo_service().predict_single(image_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Không thể nhận diện ảnh đơn.")
        raise HTTPException(status_code=500, detail="Không thể nhận diện ảnh.") from exc
    return {"status": "ok", **result}


@router.post("/api/sessions/finalize")
async def finalize_analysis_session(
    request: Request,
    db: Session = Depends(get_db),
    current_user: NguoiDung | None = Depends(get_current_user),
) -> dict[str, Any]:
    """Validate accumulated detections and optionally persist one authenticated session."""
    content_type = request.headers.get("content-type", "").casefold()
    uploads: list[UploadFile] = []
    try:
        if content_type.startswith(("multipart/form-data", "application/x-www-form-urlencoded")):
            form = await request.form()
            raw_metadata = form.get("metadata")
            uploads = [
                item
                for item in form.getlist("images")
                if getattr(item, "filename", None) and hasattr(item, "read")
            ]
            if not isinstance(raw_metadata, str):
                raise ValueError("Thiếu trường metadata dạng JSON.")
            metadata = FinalizeSessionMetadata.model_validate_json(raw_metadata)
        elif content_type.startswith("application/json"):
            metadata = FinalizeSessionMetadata.model_validate(await request.json())
        else:
            raise ValueError("Content-Type phải là application/json hoặc multipart/form-data.")
    except Exception as exc:
        if isinstance(exc, HTTPException):
            raise
        raise HTTPException(status_code=400, detail=f"Metadata không hợp lệ: {exc}") from exc

    image_count = len(metadata.image_sizes)
    if image_count > 10:
        raise HTTPException(status_code=400, detail="Mỗi phiên chỉ được tối đa 10 ảnh.")
    if current_user is None and uploads:
        raise HTTPException(
            status_code=400,
            detail="Guest chỉ được gửi metadata và không gửi ảnh.",
        )
    if current_user is not None and (
        not uploads or len(uploads) != image_count
    ):
        raise HTTPException(
            status_code=400,
            detail="Tài khoản đăng nhập phải gửi đủ ảnh tương ứng với metadata.",
        )

    class_ids_seen: set[int] = set()
    detections_by_index: dict[int, list[dict[str, Any]]] = {}
    for detection in metadata.detections:
        if detection.image_index >= image_count:
            raise HTTPException(status_code=400, detail="image_index vượt quá số ảnh trong phiên.")
        size = metadata.image_sizes[detection.image_index]
        x1, y1, x2, y2 = detection.bbox
        if (
            not all(math.isfinite(value) for value in (x1, y1, x2, y2))
            or x1 < 0
            or y1 < 0
            or x2 <= x1
            or y2 <= y1
            or x2 > size.image_width
            or y2 > size.image_height
        ):
            raise HTTPException(status_code=400, detail="Tọa độ Bounding Box không hợp lệ.")
        class_ids_seen.add(detection.class_id)
        detections_by_index.setdefault(detection.image_index, []).append(
            {
                "class_id": detection.class_id,
                "ma_lop_yolo": YoloService.CLASS_NAMES_BY_ID[detection.class_id],
                "confidence": detection.confidence,
                "bbox": detection.bbox,
                "image_width": size.image_width,
                "image_height": size.image_height,
                "image_index": detection.image_index,
            }
        )
    if not class_ids_seen:
        raise HTTPException(status_code=400, detail="Phiên cần có ít nhất một đối tượng nhận diện.")

    species_by_class = {
        YoloService.CLASS_NAMES_BY_ID[class_id]: class_id for class_id in class_ids_seen
    }
    pests = db.scalars(
        select(SauHai).where(SauHai.MaLopYOLO.in_(species_by_class))
    ).all()
    pest_by_class = {pest.MaLopYOLO: pest for pest in pests}
    if set(species_by_class) - set(pest_by_class):
        raise HTTPException(status_code=422, detail="Thiếu ánh xạ lớp YOLO trong bảng SauHai.")
    class_to_pest_id = {
        class_id: pest_by_class[species].MaSauHai
        for species, class_id in species_by_class.items()
    }
    selected_pest_ids = list(dict.fromkeys(metadata.danh_sach_ma_sau_hai))
    allowed_pest_ids = set(class_to_pest_id.values())
    if (
        len(selected_pest_ids) != len(metadata.danh_sach_ma_sau_hai)
        or not selected_pest_ids
        or not set(selected_pest_ids).issubset(allowed_pest_ids)
    ):
        raise HTTPException(
            status_code=400,
            detail="Danh sách loài xác nhận phải là các loài đã nhận diện trong phiên.",
        )
    selected_class_ids = {
        class_id
        for class_id, pest_id in class_to_pest_id.items()
        if pest_id in selected_pest_ids
    }
    counts = {pest_id: 0 for pest_id in selected_pest_ids}
    for detection in metadata.detections:
        pest_id = class_to_pest_id[detection.class_id]
        if detection.class_id in selected_class_ids:
            counts[pest_id] += 1
    counts = {pest_id: count for pest_id, count in counts.items() if count > 0}
    selected_pest_ids = list(counts)
    if not selected_pest_ids:
        raise HTTPException(status_code=400, detail="Không còn loài nào được xác nhận.")

    selected_pests = db.scalars(
        select(SauHai).where(SauHai.MaSauHai.in_(selected_pest_ids))
    ).all()
    solution_rows = db.execute(
        select(SauHaiGiaiPhap, GiaiPhapSinhHoc)
        .join(
            GiaiPhapSinhHoc,
            GiaiPhapSinhHoc.MaGiaiPhap == SauHaiGiaiPhap.MaGiaiPhap,
        )
        .where(SauHaiGiaiPhap.MaSauHai.in_(selected_pest_ids))
        .order_by(
            SauHaiGiaiPhap.DiemHieuQua.desc(),
            GiaiPhapSinhHoc.ChiPhiMoiHecta.asc(),
        )
    ).all()
    solutions_by_pest: dict[int, list[dict[str, Any]]] = {}
    for link, solution in solution_rows:
        solutions_by_pest.setdefault(link.MaSauHai, []).append(
            {
                "ma_giai_phap": solution.MaGiaiPhap,
                "ten_giai_phap": solution.TenGiaiPhap,
                "chi_phi_moi_hecta": round(float(solution.ChiPhiMoiHecta or 0), 2),
                "so_ngay_tac_dung": int(solution.SoNgayTacDung or 0),
                "diem_hieu_qua": round(float(link.DiemHieuQua or 0), 2),
                "diem_an_toan": round(float(solution.DiemAnToanMoiTruong or 0), 2),
            }
        )
    species_summary = [
        {
            "ma_sau_hai": pest.MaSauHai,
            "ma_lop_yolo": pest.MaLopYOLO,
            "ten_tieng_viet": pest.TenTiengViet,
            "ten_khoa_hoc": pest.TenKhoaHoc,
            "dac_diem_hinh_thai": pest.DacDiemHinhThai,
            "cach_thuc_gay_hai": pest.CachThucGayHai,
            "so_luong": counts[pest.MaSauHai],
            "giai_phap_goc": solutions_by_pest.get(pest.MaSauHai, []),
        }
        for pest in selected_pests
    ]
    if current_user is None:
        return {
            "status": "ok",
            "data": {
                "ma_phien": None,
                "danh_sach_loai": species_summary,
                "so_luong_theo_loai": counts,
                "tong_so_luong_phat_hien": sum(counts.values()),
            },
        }

    upload_contents: list[tuple[bytes, str]] = []
    for index, upload in enumerate(uploads):
        if upload.content_type not in {"image/jpeg", "image/png", "image/webp"}:
            raise HTTPException(status_code=400, detail=f"Ảnh thứ {index + 1} có MIME không hợp lệ.")
        content = await upload.read()
        if not content or len(content) > YoloService.MAX_IMAGE_BYTES:
            raise HTTPException(
                status_code=400,
                detail=f"Ảnh thứ {index + 1} rỗng hoặc vượt quá 5 MB.",
            )
        try:
            with Image.open(BytesIO(content)) as image_file:
                image_file.verify()
            with Image.open(BytesIO(content)) as image_file:
                image_format = image_file.format
                actual_size = image_file.size
        except Exception as exc:
            raise HTTPException(
                status_code=400, detail=f"Ảnh thứ {index + 1} bị hỏng hoặc giả mạo."
            ) from exc
        if image_format not in {"JPEG", "PNG", "WEBP"}:
            raise HTTPException(status_code=400, detail=f"Định dạng ảnh thứ {index + 1} không hỗ trợ.")
        expected_format = {
            "image/jpeg": "JPEG",
            "image/png": "PNG",
            "image/webp": "WEBP",
        }[upload.content_type]
        if image_format != expected_format:
            raise HTTPException(
                status_code=400,
                detail=f"MIME của ảnh thứ {index + 1} không khớp nội dung ảnh.",
            )
        expected = metadata.image_sizes[index]
        if actual_size != (expected.image_width, expected.image_height):
            raise HTTPException(
                status_code=400,
                detail=f"Kích thước ảnh thứ {index + 1} không khớp metadata.",
            )
        image_bgr = cv2.imdecode(np.frombuffer(content, dtype=np.uint8), cv2.IMREAD_COLOR)
        if image_bgr is None:
            raise HTTPException(status_code=400, detail=f"Không đọc được ảnh thứ {index + 1}.")
        upload_contents.append((content, image_format.lower()))

    static_root = Path(__file__).resolve().parents[1] / "static"
    saved_paths: list[Path] = []
    image_urls = []
    try:
        for index, (content, extension) in enumerate(upload_contents):
            raw_name = f"{uuid.uuid4().hex}.{extension}"
            result_name = f"{uuid.uuid4().hex}.jpg"
            original_path = static_root / "uploads" / raw_name
            result_path = static_root / "results" / result_name
            original_path.parent.mkdir(parents=True, exist_ok=True)
            result_path.parent.mkdir(parents=True, exist_ok=True)
            image_bgr = cv2.imdecode(np.frombuffer(content, dtype=np.uint8), cv2.IMREAD_COLOR)
            if image_bgr is None:
                raise RuntimeError(f"Không thể giải mã ảnh thứ {index + 1} để vẽ.")
            image_detections = [
                item
                for item in detections_by_index.get(index, [])
                if item["class_id"] in selected_class_ids
            ]
            annotated = _get_yolo_service().draw_boxes_from_coords(
                image_bgr, image_detections
            )
            if not cv2.imwrite(str(result_path), annotated):
                raise RuntimeError(f"Không thể ghi ảnh kết quả thứ {index + 1}.")
            saved_paths.append(result_path)
            original_path.write_bytes(content)
            saved_paths.append(original_path)
            image_urls.append(
                {
                    "original_url": f"/static/uploads/{raw_name}",
                    "result_url": f"/static/results/{result_name}",
                }
            )

        ai_result = {
            "danh_sach_loai": species_summary,
            "so_luong_theo_loai": counts,
            "detections": [
                item
                for image_index in sorted(detections_by_index)
                for item in detections_by_index[image_index]
                if item["class_id"] in selected_class_ids
            ],
            "images": image_urls,
        }
        session = PhienPhanTich(
            MaNguoiDung=current_user.MaNguoiDung,
            DuongDanAnhGoc=image_urls[0]["original_url"],
            DuongDanAnhKetQua=image_urls[0]["result_url"],
            QuyMoDienTich=metadata.quy_mo_dien_tich,
            NhietDo=metadata.nhiet_do,
            DoAm=metadata.do_am,
            KetQuaAI_JSON=ai_result,
        )
        db.add(session)
        db.commit()
        db.refresh(session)
        return {
            "status": "ok",
            "data": {
                "ma_phien": session.MaPhien,
                "danh_sach_loai": species_summary,
                "so_luong_theo_loai": counts,
                "tong_so_luong_phat_hien": sum(counts.values()),
                "images": image_urls,
            },
        }
    except Exception as exc:
        db.rollback()
        for path in saved_paths:
            path.unlink(missing_ok=True)
        if isinstance(exc, HTTPException):
            raise
        logger.exception("Không thể lưu phiên phân tích.")
        raise HTTPException(status_code=500, detail="Không thể lưu phiên phân tích.") from exc


@router.post("/api/analyze")
def analyze(
    image: UploadFile = File(...),
    nhiet_do: Decimal | None = Form(default=None),
    do_am: Decimal | None = Form(default=None),
    ma_nguoi_dung: int | None = Form(default=None),
    giai_doan_lua: str | None = Form(default=None),
    mua_vu: str | None = Form(default=None),
    vung_mien: str | None = Form(default=None),
    quy_mo_dien_tich: str | None = Form(default=None),
    db: Session = Depends(get_db),
    current_user: NguoiDung | None = Depends(get_current_user),
) -> dict[str, Any]:
    """Nhận diện ảnh; chỉ user có JWT mới tạo lịch sử trong database."""
    if not image.content_type or not image.content_type.startswith("image/"):
        raise HTTPException(status_code=415, detail="File tải lên phải là ảnh.")

    image_bytes = image.file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Ảnh tải lên không được rỗng.")

    try:
        ai_result = _get_yolo_service().predict(image_bytes)
        analysis_session: PhienPhanTich | None = None
        if current_user is not None:
            analysis_session = PhienPhanTich(
                MaNguoiDung=current_user.MaNguoiDung,
                DuongDanAnhGoc=image.filename or "uploaded_image",
                DuongDanAnhKetQua=ai_result["đường_dẫn_ảnh_kết_quả"],
                QuyMoDienTich=quy_mo_dien_tich,
                NhietDo=nhiet_do,
                DoAm=do_am,
                KetQuaAI_JSON=ai_result,
            )
            db.add(analysis_session)
            db.flush()

        pest_details = _find_pest_details(db, ai_result)
        solution_links = _find_solutions(db, ai_result)
        basic_solutions = list(
            {
                item["MaGiaiPhap"]: {
                    "ma_giai_phap": item["MaGiaiPhap"],
                    "ten_giai_phap": item["TenGiaiPhap"],
                }
                for item in solution_links
            }.values()
        )

        if nhiet_do is None or do_am is None:
            if analysis_session is not None:
                db.commit()
                db.refresh(analysis_session)
            return {
                "status": "ok",
                "message": "Nhận diện ảnh thành công",
                "data": {
                    "ma_phien": analysis_session.MaPhien if analysis_session else None,
                    "ket_qua_ai": ai_result,
                    "giai_phap_co_ban": basic_solutions,
                    "thong_tin_sau_hai": pest_details,
                    "ket_qua_dss": None,
                },
            }

        density = _dss_service.calculate_density(
            ai_result["tổng_số_lượng_phát_hiện"], quy_mo_dien_tich or "1"
        )
        ahp_result: dict[str, Any] = {
            **density,
            "xep_hang": [],
            "giai_thich_top_1": "Chưa chạy AHP.",
        }
        config = db.scalar(select(CauHinhDSS).order_by(CauHinhDSS.MaCauHinh.desc()))
        if config is not None and solution_links and density["severity"] != "Không phát hiện":
            ahp_result = _dss_service.calculate_ahp_ranking(
                config.MaTranSoSanh_JSON,
                solution_links,
                total_bounding_boxes=ai_result["tổng_số_lượng_phát_hiện"],
                quy_mo_dien_tich=quy_mo_dien_tich,
            )

        historical_data = db.scalars(select(LichSuCanhTac)).all()
        knn_result: list[dict[str, Any]] = []
        if giai_doan_lua and mua_vu and vung_mien and historical_data:
            knn_result = _dss_service.find_similar_cases(
                {
                    "GiaiDoanLua": giai_doan_lua,
                    "MuaVu": mua_vu,
                    "VungMien": vung_mien,
                    "NhietDo": nhiet_do,
                    "DoAm": do_am,
                },
                historical_data,
            )

        dss_result = {
            "ahp": ahp_result,
            "knn": knn_result,
        }
        if analysis_session is not None:
            analysis_session.KetQuaDSS_JSON = dss_result
            db.commit()
            db.refresh(analysis_session)
        return {
            "status": "ok",
            "message": "Phân tích ảnh thành công",
            "data": {
                "ma_phien": analysis_session.MaPhien if analysis_session else None,
                "ket_qua_ai": ai_result,
                "giai_phap_co_ban": basic_solutions,
                "thong_tin_sau_hai": pest_details,
                "ket_qua_dss": dss_result,
            },
        }
    except HTTPException:
        db.rollback()
        raise
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        db.rollback()
        logger.exception("Không thể hoàn tất phân tích ảnh.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Không thể hoàn tất phân tích ảnh.",
        ) from exc


def _find_solutions(db: Session, ai_result: dict[str, Any]) -> list[dict[str, Any]]:
    objects = ai_result.get("danh_sách_đối_tượng", [])
    class_names = {
        item.get("ma_lop_yolo")
        for item in objects
        if isinstance(item, dict) and item.get("ma_lop_yolo")
    }
    if not class_names:
        return []

    links = db.execute(
        select(SauHaiGiaiPhap, GiaiPhapSinhHoc)
        .join(SauHai, SauHai.MaSauHai == SauHaiGiaiPhap.MaSauHai)
        .join(
            GiaiPhapSinhHoc,
            GiaiPhapSinhHoc.MaGiaiPhap == SauHaiGiaiPhap.MaGiaiPhap,
        )
        .where(SauHai.MaLopYOLO.in_(class_names))
    ).all()
    return [
        {
            "MaGiaiPhap": solution.MaGiaiPhap,
            "TenGiaiPhap": solution.TenGiaiPhap,
            "DiemHieuQua": link.DiemHieuQua or 0,
            "ChiPhiMoiHecta": solution.ChiPhiMoiHecta or 0,
            "SoNgayTacDung": solution.SoNgayTacDung,
            "DiemAnToanMoiTruong": solution.DiemAnToanMoiTruong or 0,
        }
        for link, solution in links
    ]


def _find_pest_details(db: Session, ai_result: dict[str, Any]) -> list[dict[str, Any]]:
    class_names = {
        item.get("ma_lop_yolo")
        for item in ai_result.get("danh_sách_đối_tượng", [])
        if isinstance(item, dict) and item.get("ma_lop_yolo")
    }
    if not class_names:
        return []
    pests = db.scalars(select(SauHai).where(SauHai.MaLopYOLO.in_(class_names))).all()
    return [
        {
            "ma_lop_yolo": pest.MaLopYOLO,
            "ten_tieng_viet": pest.TenTiengViet,
            "ten_khoa_hoc": pest.TenKhoaHoc,
            "vong_doi": pest.VongDoi,
            "dac_diem_hinh_thai": pest.DacDiemHinhThai,
            "cach_thuc_gay_hai": pest.CachThucGayHai,
            "muc_do_gay_hai": pest.MucDoGayHai,
            "trieu_chung_gay_hai": pest.TrieuChungGayHai,
        }
        for pest in pests
    ]
