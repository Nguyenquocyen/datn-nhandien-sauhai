# CẤU TRÚC MÃ NGUỒN DỰ ÁN AGROSCAN AI (GỌN GÀNG & DỄ GIẢI TRÌNH KHI BẢO VỆ)

Dự án được chia tách rõ ràng thành **3 khối độc lập** ở thư mục gốc `Code1/`:
1. **Khởi chạy & Môi trường**: `.venv/`, `run_all.bat` (chạy Online `quocyen.cv`), `run_local.bat` (dự phòng chạy nội bộ `http://127.0.0.1:8000`)
2. **Tài liệu & Ảnh Demo bảo vệ**: `Demo_BaoVe_5Loai/` (40 ảnh chuẩn 5 loài + 3 thư mục Combo + Cẩm nang bảo vệ)
3. **Mã nguồn chính (`Code/`)**: Tổ chức theo kiến trúc phân lớp **Router → Service → Database/Model** + **Frontend (Templates/Static)** + **Huấn luyện AI (Training/Datasets/Runs)**

---

## 1. Sơ đồ cây thư mục chuẩn

```text
Code1/
├── .venv/                         # Môi trường ảo Python 3.11 (thư viện chạy Web)
├── run_all.bat                    # Khởi chạy đầy đủ: MariaDB + FastAPI + Cloudflare Tunnel (https://quocyen.cv)
├── run_local.bat                  # Dự phòng chạy nội bộ: MariaDB + FastAPI (http://127.0.0.1:8000, không cần Tunnel)
├── Demo_BaoVe_5Loai/              # Kho ảnh Demo chuẩn 5 loài + Combo Kịch bản A/B + Cẩm nang bảo vệ
├── README_CAU_TRUC_CODE.md        # Tài liệu tóm tắt cấu trúc code này
└── Code/                          # TOÀN BỘ MÃ NGUỒN CHÍNH CỦA HỆ THỐNG
    ├── main.py                    # [Điểm khởi chạy] Khởi tạo FastAPI, gắn Static/Templates và 5 Router
    ├── database.py                # [CSDL] Kết nối MariaDB/MySQL qua SQLAlchemy ORM
    ├── models.py                  # [CSDL] Định nghĩa 11 bảng ORM (Hybrid SQL–JSON)
    ├── schemas.py                 # [Xác thực dữ liệu] Định nghĩa cấu trúc Request/Response Pydantic
    ├── security.py                # [Bảo mật] Xác thực Google ID Token & cấp/kiểm tra JWT (7 ngày)
    ├── init_db.sql                # [Khởi tạo DB] Script SQL tạo 11 bảng & khóa ngoại
    ├── seed_data.py               # [Nạp tri thức] Nạp 5 loài sâu, 10 giải pháp, 28 liên kết, 6 xung đột, 30 ca KNN
    ├── .env / .env.example        # Biến môi trường bảo mật (DB URL, JWT Secret, Google ID, Gemini Key)
    ├── requirements.txt           # Danh sách thư viện Python cần cài
    │
    ├── routers/                   # TẦNG ĐIỀU HƯỚNG API (Tiếp nhận HTTP Request từ trình duyệt)
    │   ├── auth.py                # POST /api/auth/google (Đăng nhập Google -> trả JWT)
    │   ├── analyze.py             # POST /api/analyze/single, /api/sessions/finalize, /api/dss (Lõi AI & DSS)
    │   ├── dictionary.py          # GET /api/dictionary (Từ điển 5 loài sâu hại)
    │   ├── history.py             # GET & DELETE /api/history (Nhật ký phân tích, bắt buộc JWT)
    │   └── chat.py                # POST /api/chat (Chatbot Strict RAG SSE Streaming)
    │
    ├── services/                  # TẦNG XỬ LÝ NGHIỆP VỤ LÕI ("BỘ NÃO" CỦA HỆ THỐNG)
    │   ├── yolo_service.py        # Nạp best.pt, suy luận YOLO11s (conf=0,40) trên RAM & vẽ khung OpenCV
    │   ├── dss_service.py         # Phễu lọc 4 bước: Set Cover, CSP/DAG Kahn, Saaty AHP (RGMM, CR<=0,10) & Gower KNN (K=3)
    │   ├── chat_service.py        # Domain Guardrail + truy vấn SQL Strict RAG + tóm tắt phiên đa loài
    │   └── llm_service.py         # Kết nối Gemini 2.5 Flash API ở chế độ stream=True
    │
    ├── templates/                 # TẦNG GIAO DIỆN HTML (Jinja2 + Tailwind CSS)
    │   ├── base.html              # Khung chung: thanh điều hướng, PWA, nút nổi Chatbot
    │   ├── dashboard.html         # Trang chủ: Quét đa ảnh, Tra cứu Tầng 1, Form DSS 6 trượt AHP & 3 ca KNN
    │   ├── dictionary.html        # Trang Từ điển 5 loài sâu hại lúa
    │   └── history.html           # Trang Nhật ký quét đa loài (dành cho tài khoản đăng nhập)
    │
    ├── static/                    # TÀI NGUYÊN TĨNH PHÍA TRÌNH DUYỆT (Frontend)
    │   ├── js/main.js             # Toàn bộ logic Frontend: nén ảnh Canvas 1280px, gọi API, kéo trượt AHP, render SSE
    │   ├── manifest.json & sw.js  # Cấu hình cài đặt ứng dụng PWA (Network-Only)
    │   ├── icons/                 # Biểu tượng ứng dụng PWA
    │   ├── images/pests/          # 5 ảnh chuẩn độ phân giải cao của 5 loài sâu (cho Từ điển)
    │   ├── uploads/ & results/    # Ảnh gốc & ảnh vẽ khung OpenCV lưu cho người dùng đăng nhập JWT
    │
    ├── models/                    # TRỌNG SỐ AI ĐANG CHẠY WEB
    │   └── best.pt                # Trọng số YOLO11s Student train-4 (19,2 MB) đang nạp vào Web
    │
    ├── training/                  # KHỐI TIỀN XỬ LÝ & HUẤN LUYỆN AI (OFFLINE)
    │   ├── clean_boxes.py         # Lọc MD5, tách 320 hộp thật & cô lập 2.756 nhãn giả 1x1
    │   ├── auto_label_dummy.py    # Class-Constrained Pseudo-Labeling (Teacher -> cứu 1.001 ảnh)
    │   ├── train_yolo.py          # Huấn luyện Student YOLO11s & đánh giá độc lập tập test
    │   ├── rice_pests.yaml        # Khai báo đường dẫn train/val/test & 5 lớp sâu hại
    │   └── yolo11s.pt             # Trọng số nền COCO dùng cho Transfer Learning
    │
    ├── datasets/                  # BỘ DỮ LIỆU HUẤN LUYỆN & KIỂM THỬ
    │   └── rice_pests_5classes/   # 1.225 train / 48 val / 48 test độc lập + dummy_pool
    │
    └── runs/detect/               # BẰNG CHỨNG KẾT QUẢ HUẤN LUYỆN (KHỚP QUYỂN WORD)
        ├── teacher_5classes/      # Giai đoạn 1: Teacher (224 ảnh thật)
        ├── train-4/               # Giai đoạn 2: Student chính thức (1.225 ảnh, results.png)
        └── test-3/                # Đánh giá độc lập (48 ảnh / 51 box, Confusion Matrix, F1-Curve)
```

---

## 2. Cách trả lời nhanh khi Giảng viên mở Code hỏi trực tiếp

1. **Thầy hỏi: "Web khởi chạy từ đâu và đi theo luồng nào?"**
   - Trả lời: Khởi chạy từ `run_all.bat` gọi `uvicorn Code.main:app`. Mọi chức năng chia rõ **3 tầng**: giao diện ở `templates/` + `static/js/main.js` → gửi API vào `routers/` → gọi thuật toán xử lý ở `services/` → đọc/ghi MariaDB qua `models.py` & `database.py`.
2. **Thầy hỏi: "Đoạn code nhận diện AI YOLO nằm ở file nào?"**
   - Trả lời: Nằm ở `Code/services/yolo_service.py` (nạp `Code/models/best.pt`, `confidence = 0.40`, hàm `predict_single` suy luận trên RAM, hàm `draw_boxes_from_coords` vẽ khung bằng OpenCV khi chốt phiên để không chạy lại YOLO). API gọi nó là `Code/routers/analyze.py`.
3. **Thầy hỏi: "Đoạn code tính AHP (RGMM, CR ≤ 0,10), Set Cover, CSP/DAG và Gower KNN nằm ở đâu?"**
   - Trả lời: Toàn bộ nằm gọn trong `Code/services/dss_service.py` (hàm `analyze_multi_pest` điều phối Phễu lọc 4 bước: `_minimal_covers`, lọc `XungDotGiaiPhap` & lập lịch Kahn DAG, `_ahp_weights` tính RGMM & chặn `CR > 0,10`, cùng `_gower_cases` tính khoảng cách Gower 5 đặc trưng + chọn xen kẽ Round-Robin K = 3).
4. **Thầy hỏi: "Cơ sở dữ liệu và dữ liệu tri thức nạp từ đâu?"**
   - Trả lời: Cấu trúc 11 bảng nằm ở `Code/models.py` (ORM) và `Code/init_db.sql`; bộ tri thức chuẩn (5 loài, 10 giải pháp ĐBSCL, 28 liên kết, 6 cặp xung đột, 30 ca KNN) nạp bằng `Code/seed_data.py`.
5. **Thầy hỏi: "Code huấn luyện AI nằm ở đâu?"**
   - Trả lời: Nằm gọn trong `Code/training/` (`clean_boxes.py` → `auto_label_dummy.py` → `train_yolo.py` với `rice_pests.yaml` và trọng số nền `yolo11s.pt`); kết quả đối chứng nằm trong `Code/runs/detect/` (`teacher_5classes`, `train-4`, `test-3`).
