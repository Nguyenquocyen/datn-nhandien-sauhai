"""Seed the five rice pests, IPM solutions, conflicts, and sample field cases."""

from __future__ import annotations

import os
import sys
from pathlib import Path

import bcrypt
from dotenv import load_dotenv
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from Code.database import SessionLocal
    from Code.models import (
        CauHinhDSS,
        GiaiDoanLua,
        GiaiPhapSinhHoc,
        KetQuaCanhTac,
        LichSuCanhTac,
        LoaiXungDotGiaiPhap,
        MuaVu,
        NguoiDung,
        SauHai,
        SauHaiGiaiPhap,
        VaiTroNguoiDung,
        VungMien,
        XungDotGiaiPhap,
    )
else:
    from .database import SessionLocal
    from .models import (
        CauHinhDSS,
        GiaiDoanLua,
        GiaiPhapSinhHoc,
        KetQuaCanhTac,
        LichSuCanhTac,
        LoaiXungDotGiaiPhap,
        MuaVu,
        NguoiDung,
        SauHai,
        SauHaiGiaiPhap,
        VaiTroNguoiDung,
        VungMien,
        XungDotGiaiPhap,
    )

load_dotenv(Path(__file__).resolve().parent / ".env", override=False)

PESTS = [
    (
        "rice_leaf_roller",
        "Sâu cuốn lá nhỏ",
        "Cnaphalocrocis medinalis",
        "18-25 ngày",
        "Sâu non cuốn lá và ăn nhu mô xanh, gây hại mạnh từ giai đoạn đẻ nhánh đến đón đòng.",
        ["ĐBSCL", "Đồng bằng sông Hồng", "Duyên hải miền Trung"],
        ["Lúa"],
        "Bướm nhỏ màu vàng nâu; sâu non màu xanh, nhả tơ cuốn lá.",
        "Sâu non cuốn lá rồi cạo nhu mô xanh, làm lá bạc trắng và giảm quang hợp.",
        "Mức độ gây hại tăng khi mật độ cao, nhất là giai đoạn đẻ nhánh - làm đòng.",
    ),
    (
        "brown_planthopper",
        "Rầy nâu",
        "Nilaparvata lugens",
        "25-30 ngày",
        "Rầy tập trung ở gốc lúa chích hút nhựa, có thể gây cháy rầy và truyền bệnh virus.",
        ["ĐBSCL", "Đông Nam Bộ", "Đồng bằng sông Hồng"],
        ["Lúa"],
        "Rầy trưởng thành màu nâu vàng; rầy non trắng kem đến nâu.",
        "Chích hút ở gốc và bẹ lá, gây cháy rầy và có thể truyền bệnh virus.",
        "Nguy cơ tăng ở ruộng sạ dày, thừa đạm hoặc thiếu thiên địch.",
    ),
    (
        "asiatic_rice_borer",
        "Sâu đục thân 5 vạch",
        "Chilo suppressalis",
        "35-40 ngày",
        "Sâu non đục thân lúa, có thể làm dảnh héo hoặc bông bạc khi lúa trổ.",
        ["Đồng bằng sông Hồng", "Trung du miền núi phía Bắc", "ĐBSCL"],
        ["Lúa"],
        "Bướm vàng nâu có vạch sẫm; sâu non trắng ngà, đầu nâu.",
        "Đục mô thân, làm đứt mạch dẫn, gây héo dảnh hoặc bông bạc.",
        "Cần theo dõi ổ trứng và tỷ lệ dảnh héo, bông bạc.",
    ),
    (
        "rice_leaf_caterpillar",
        "Sâu cuốn lá lớn",
        "Marasmia patnalis / Parnara guttata",
        "Khoảng 20 ngày",
        "Sâu non cuốn hoặc gập lá bằng tơ và cắn khuyết phiến lá, thường gây hại giai đoạn đẻ nhánh.",
        ["ĐBSCL", "Đồng bằng sông Hồng"],
        ["Lúa"],
        "Sâu non màu xanh, đầu nâu; cuốn hoặc gập lá để trú ẩn.",
        "Cắn khuyết phiến lá, làm giảm diện tích lá xanh.",
        "Cần đánh giá mật độ và tỷ lệ lá bị hại trước khi can thiệp.",
    ),
    (
        "rice_gall_midge",
        "Muỗi hành / Sâu năn",
        "Orseolia oryzae",
        "17-25 ngày",
        "Ấu trùng làm bẹ lúa phình thành dạng cọng hành, tạo chồi vô hiệu và ảnh hưởng khả năng trổ bông.",
        ["ĐBSCL", "Đông Nam Bộ", "Duyên hải miền Trung"],
        ["Lúa", "Lúa hoang"],
        "Con trưởng thành giống muỗi nhỏ; ấu trùng sống trong bẹ lúa.",
        "Phá đỉnh sinh trưởng, tạo dảnh vô hiệu dạng cọng hành.",
        "Thiệt hại tăng khi sâu phát sinh nhiều lứa và làm mất chồi hữu hiệu.",
    ),
]

SOLUTIONS = [
    (
        "Chế phẩm nấm xanh Metarhizium anisopliae",
        "Dùng chế phẩm nấm xanh theo nhãn khi đối tượng còn non và điều kiện phù hợp.",
        580000, 6, 9.5,
        "Nấm ký sinh côn trùng, góp phần làm giảm quần thể sâu hại.",
        "Phun chiều mát, ưu tiên đối tượng non và tuân thủ hướng dẫn sản phẩm.",
        "Không phối hợp tùy tiện với thuốc diệt nấm; thử trên diện tích nhỏ. Phun vào sáng sớm hoặc chiều mát (tránh nắng gắt làm tia UV giảm hiệu lực chế phẩm) và rửa sạch bình phun hóa chất/thuốc trừ nấm trước khi pha.",
        "Tác nhân nấm ký sinh côn trùng được sử dụng trong quản lý sinh học.",
    ),
    (
        "Chế phẩm nấm trắng Beauveria bassiana",
        "Dùng chế phẩm nấm trắng theo nhãn, phun chiều mát.",
        560000, 6, 9.5,
        "Nấm ký sinh qua lớp biểu bì của côn trùng.",
        "Dùng khi sâu còn non và điều kiện ẩm độ phù hợp.",
        "Không phối hợp tùy tiện với thuốc diệt nấm. Phun vào sáng sớm hoặc chiều mát (tránh nắng gắt làm tia UV giảm hiệu lực chế phẩm) và rửa sạch bình phun hóa chất/thuốc trừ nấm trước khi pha.",
        "Beauveria bassiana là tác nhân kiểm soát sinh học côn trùng.",
    ),
    (
        "Chế phẩm vi khuẩn sinh học Bacillus thuringiensis (Bt)",
        "Dùng Bt đúng đối tượng sâu non bộ Cánh vảy.",
        550000, 3, 9.5,
        "Độc tố Bt tác động qua đường ăn của sâu non mẫn cảm.",
        "Phun khi sâu tuổi nhỏ và phủ đều tán lá theo nhãn.",
        "Hiệu quả giảm khi sâu lớn; không dùng sai đối tượng. Phun vào sáng sớm hoặc chiều mát (tránh nắng gắt làm tia UV giảm hiệu lực chế phẩm) và rửa sạch bình phun hóa chất/thuốc trừ nấm trước khi pha.",
        "Bacillus thuringiensis được dùng để kiểm soát một số sâu non Lepidoptera.",
    ),
    (
        "Nhân nuôi và thả Ong ký sinh trứng (Trichogramma, Telenomus, Platygaster)",
        "Thả ong ký sinh theo hướng dẫn chuyên môn và thời điểm phát sinh trứng.",
        380000, 6, 10.0,
        "Ong ký sinh làm giảm tỷ lệ trứng sâu nở; nhóm có Platygaster phù hợp nội dung về Muỗi hành.",
        "Treo thẻ ong theo lịch phát sinh và khuyến cáo của cán bộ bảo vệ thực vật.",
        "Hạn chế thuốc phổ rộng trong thời gian ong hoạt động.",
        "Ký sinh trứng là biện pháp sinh học trong quản lý dịch hại tổng hợp.",
    ),
    (
        "Bảo tồn thiên địch bắt mồi tự nhiên (Nhện sói Lycosa, Bọ xít mù xanh Cyrtorhinus, Kiến ba khoang)",
        "Hạn chế thuốc phổ rộng và duy trì sinh cảnh thích hợp cho thiên địch.",
        220000, 8, 10.0,
        "Bảo vệ thiên địch bản địa để hỗ trợ điều hòa quần thể dịch hại.",
        "Giảm thuốc phổ rộng và quản lý bờ ruộng hợp lý.",
        "Không xem đây là biện pháp xử lý tức thời khi mật độ vượt ngưỡng.",
        "Bảo tồn thiên địch là nguyên tắc của quản lý dịch hại tổng hợp.",
    ),
    (
        "Biện pháp Kỹ thuật Canh tác tổng hợp (IPM: Điều tiết nước, giảm giống, cân đối đạm, luân canh)",
        "Kết hợp giống, mật độ gieo sạ, dinh dưỡng, nước và theo dõi đồng ruộng.",
        250000, 10, 10.0,
        "Phối hợp biện pháp canh tác để giảm nguy cơ phát sinh và lây lan dịch hại.",
        "Ra quyết định theo ngưỡng và giai đoạn lúa, điều chỉnh theo vùng.",
        "Không phun theo lịch cố định; cần theo dõi ruộng thường xuyên.",
        "IPM phối hợp biện pháp canh tác, sinh học và vật lý.",
    ),
    (
        "Bẫy đèn theo dõi và bắt bướm trưởng thành",
        "Dùng bẫy đèn theo dõi cao điểm và hỗ trợ giảm một phần côn trùng trưởng thành.",
        320000, 8, 9.0,
        "Ánh sáng thu hút một phần côn trùng trưởng thành hoạt động ban đêm.",
        "Đặt bẫy tại vị trí phù hợp và ghi nhận lượng bắt.",
        "Bẫy không thay thế điều tra đồng ruộng hoặc biện pháp quản lý khác.",
        "Bẫy đèn được dùng chủ yếu để giám sát trong quản lý dịch hại.",
    ),
    (
        "Chế phẩm thảo mộc tỏi - ớt",
        "Chỉ dùng chế phẩm có nguồn gốc rõ ràng, theo hướng dẫn.",
        380000, 3, 8.0,
        "Một số hợp chất thực vật có thể hỗ trợ xua đuổi hoặc giảm sự ăn.",
        "Phun thử trên diện tích nhỏ và tránh nắng gắt.",
        "Nồng độ không phù hợp có thể gây hại cây; không tự pha thiếu kiểm soát. Phun vào sáng sớm hoặc chiều mát (tránh nắng gắt làm tia UV giảm hiệu lực chế phẩm) và rửa sạch bình phun hóa chất/thuốc trừ nấm trước khi pha.",
        "Chế phẩm thực vật là công cụ hỗ trợ IPM, hiệu quả phụ thuộc công thức.",
    ),
    (
        "Dầu khoáng sinh học (SK Enspray)",
        "Sử dụng dầu khoáng theo nhãn và khuyến cáo địa phương.",
        470000, 3, 8.5,
        "Dầu khoáng có thể tác động vật lý lên một số dịch hại khi sử dụng đúng cách.",
        "Phun đúng liều và thời điểm ghi trên nhãn sản phẩm.",
        "Không pha hoặc phun chung với chế phẩm nấm ký sinh. Phun vào sáng sớm hoặc chiều mát (tránh nắng gắt làm tia UV giảm hiệu lực chế phẩm) và rửa sạch bình phun hóa chất/thuốc trừ nấm trước khi pha.",
        "Tuân thủ hướng dẫn sử dụng và tương kỵ của sản phẩm.",
    ),
    (
        "Chế phẩm thảo mộc tinh dầu Neem (Azadirachtin)",
        "Dùng chế phẩm Neem theo nhãn, đúng đối tượng và thời điểm.",
        520000, 3, 9.0,
        "Azadirachtin có tác động sinh học lên một số côn trùng gây hại.",
        "Phun theo nhãn sản phẩm, tránh ảnh hưởng thiên địch có ích.",
        "Hiệu quả phụ thuộc chế phẩm, liều lượng và thời điểm sử dụng. Phun vào sáng sớm hoặc chiều mát (tránh nắng gắt làm tia UV giảm hiệu lực chế phẩm) và rửa sạch bình phun hóa chất/thuốc trừ nấm trước khi pha.",
        "Azadirachtin là hoạt chất có nguồn gốc thực vật được dùng trong quản lý dịch hại.",
    ),
]

METARHIZIUM = "Chế phẩm nấm xanh Metarhizium anisopliae"
BEAUVERIA = "Chế phẩm nấm trắng Beauveria bassiana"
BT = "Chế phẩm vi khuẩn sinh học Bacillus thuringiensis (Bt)"
PARASITOID = "Nhân nuôi và thả Ong ký sinh trứng (Trichogramma, Telenomus, Platygaster)"
SK_ENSPRAY = "Dầu khoáng sinh học (SK Enspray)"
NEEM = "Chế phẩm thảo mộc tinh dầu Neem (Azadirachtin)"

LINKS = [
    ("rice_leaf_roller", BT, 9.2),
    ("rice_leaf_roller", BEAUVERIA, 8.8),
    ("rice_leaf_roller", PARASITOID, 8.6),
    ("rice_leaf_roller", SK_ENSPRAY, 8.0),
    ("rice_leaf_roller", NEEM, 8.2),
    ("rice_leaf_roller", "Bẫy đèn theo dõi và bắt bướm trưởng thành", 7.8),
    ("rice_leaf_roller", "Biện pháp Kỹ thuật Canh tác tổng hợp (IPM: Điều tiết nước, giảm giống, cân đối đạm, luân canh)", 8.0),
    ("brown_planthopper", METARHIZIUM, 9.3),
    ("brown_planthopper", "Bảo tồn thiên địch bắt mồi tự nhiên (Nhện sói Lycosa, Bọ xít mù xanh Cyrtorhinus, Kiến ba khoang)", 8.9),
    ("brown_planthopper", "Biện pháp Kỹ thuật Canh tác tổng hợp (IPM: Điều tiết nước, giảm giống, cân đối đạm, luân canh)", 8.5),
    ("brown_planthopper", SK_ENSPRAY, 8.2),
    ("brown_planthopper", NEEM, 8.4),
    ("brown_planthopper", "Chế phẩm thảo mộc tỏi - ớt", 7.0),
    ("asiatic_rice_borer", PARASITOID, 9.0),
    ("asiatic_rice_borer", BT, 8.6),
    ("asiatic_rice_borer", METARHIZIUM, 8.2),
    ("asiatic_rice_borer", "Biện pháp Kỹ thuật Canh tác tổng hợp (IPM: Điều tiết nước, giảm giống, cân đối đạm, luân canh)", 8.1),
    ("asiatic_rice_borer", "Bẫy đèn theo dõi và bắt bướm trưởng thành", 8.2),
    ("rice_leaf_caterpillar", BT, 9.1),
    ("rice_leaf_caterpillar", BEAUVERIA, 8.7),
    ("rice_leaf_caterpillar", PARASITOID, 8.2),
    ("rice_leaf_caterpillar", NEEM, 8.1),
    ("rice_leaf_caterpillar", "Bẫy đèn theo dõi và bắt bướm trưởng thành", 7.5),
    ("rice_leaf_caterpillar", "Biện pháp Kỹ thuật Canh tác tổng hợp (IPM: Điều tiết nước, giảm giống, cân đối đạm, luân canh)", 7.8),
    ("rice_gall_midge", PARASITOID, 9.3),
    ("rice_gall_midge", "Biện pháp Kỹ thuật Canh tác tổng hợp (IPM: Điều tiết nước, giảm giống, cân đối đạm, luân canh)", 8.5),
    ("rice_gall_midge", "Bảo tồn thiên địch bắt mồi tự nhiên (Nhện sói Lycosa, Bọ xít mù xanh Cyrtorhinus, Kiến ba khoang)", 7.8),
    ("rice_gall_midge", "Bẫy đèn theo dõi và bắt bướm trưởng thành", 7.2),
]

SOURCE_URLS = {
    "rice_leaf_roller": "https://nongnghiepavn.com/bien-phap-phong-tru-sau-cuon-la-nho-hai-lua-trong-canh-tac-huu-co/",
    "brown_planthopper": "http://www.khuyennongbacgiang.vn/ves-portal/210/Su-dung-nam-xanh-Metarhizium-anisopliae-tru-ray-nau.html",
    "asiatic_rice_borer": "https://nongnghiepsofa.com/cac-loai-sau-hai-tren-lua/",
    "rice_leaf_caterpillar": "https://nongnghiepsofa.com/cac-loai-sau-hai-tren-lua/",
    "rice_gall_midge": "https://nongnghiepsofa.com/cac-loai-sau-hai-tren-lua/",
}

# Ánh xạ tài liệu gốc theo từng giải pháp sinh học (khớp 100% TLTK [1]-[7] trong Báo cáo ĐATN)
SOLUTION_SOURCES = {
    BT: (
        "https://scvcl-chem.com.vn/san-pham/dipel-6-4wg-bt/",
        "Tham khảo tài liệu chế phẩm vi khuẩn sinh học Bt (Dipel 6.4WG – TLTK [7]). Số liệu bối cảnh ở bản ghi này là kịch bản seed mô phỏng.",
    ),
    BEAUVERIA: (
        "https://nhandan.vn/ung-dung-hai-chung-nam-diet-ray-nau-post492249.html",
        "Tham khảo bài viết Viện Lúa ĐBSCL về chế phẩm nấm sinh học Ometar & Biovip (Báo Nhân Dân – TLTK [7]). Số liệu bối cảnh là kịch bản seed mô phỏng.",
    ),
    METARHIZIUM: (
        "http://www.khuyennongbacgiang.vn/ves-portal/210/Su-dung-nam-xanh-Metarhizium-anisopliae-tru-ray-nau.html",
        "Tham khảo tài liệu Khuyến nông về ứng dụng nấm xanh Metarhizium anisopliae (TLTK [2]). Số liệu bối cảnh là kịch bản seed mô phỏng.",
    ),
    PARASITOID: (
        "https://rynantech.vn/product/ong-mat-do-trichogramma-sp/",
        "Tham khảo tài liệu kỹ thuật thả Ong ký sinh trứng Trichogramma (RYNAN VN – TLTK [7]). Số liệu bối cảnh là kịch bản seed mô phỏng.",
    ),
    SK_ENSPRAY: (
        "https://www.spchcmc.vn/VN/San-Pham-Chi-Tiet/SK-ENSPRAY-99-EC-1-43.html",
        "Tham khảo tài liệu kỹ thuật Dầu khoáng sinh học SK Enspray 99 EC (BVTV Sài Gòn SPC – TLTK [7]). Số liệu bối cảnh là kịch bản seed mô phỏng.",
    ),
    NEEM: (
        "https://nongnghiepavn.com/bien-phap-phong-tru-sau-cuon-la-nho-hai-lua-trong-canh-tac-huu-co/",
        "Tham khảo tài liệu phòng trừ sâu hại lúa trong canh tác hữu cơ bằng chế phẩm thảo mộc Neem (Nông Nghiệp AVN – TLTK [4]). Số liệu bối cảnh là kịch bản seed mô phỏng.",
    ),
    "Biện pháp Kỹ thuật Canh tác tổng hợp (IPM: Điều tiết nước, giảm giống, cân đối đạm, luân canh)": (
        "https://khuyennongvn.gov.vn/portals/0/tailieu/2014/11/host/ttr22_dtuong_2012.pdf",
        "Tham khảo Hướng dẫn kỹ thuật quản lý dịch hại tổng hợp IPM của Trung tâm Khuyến nông Quốc gia (TLTK [6]). Số liệu bối cảnh là kịch bản seed mô phỏng.",
    ),
    "Bẫy đèn theo dõi và bắt bướm trưởng thành": (
        "https://sansangxuatkhau.ppd.gov.vn/FileUpload/Documents/181129_book_1_sach_hd2911_con_trungpdf.pdf",
        "Tham khảo Sổ tay nhận biết và theo dõi côn trùng gây hại của Cục Bảo vệ thực vật – Bộ NN&PTNT (TLTK [1]). Số liệu bối cảnh là kịch bản seed mô phỏng.",
    ),
    "Bảo tồn thiên địch bắt mồi tự nhiên (Nhện sói Lycosa, Bọ xít mù xanh Cyrtorhinus, Kiến ba khoang)": (
        "https://nongnghiepsofa.com/cac-loai-sau-hai-tren-lua/",
        "Tham khảo tài liệu phòng trừ và bảo tồn thiên địch tự nhiên trên ruộng lúa (Nông Nghiệp SOFA – TLTK [5]). Số liệu bối cảnh là kịch bản seed mô phỏng.",
    ),
    "Chế phẩm thảo mộc tỏi - ớt": (
        "https://chicucttbvtvhcm.gov.vn/chuyen-de-ky-thuat/ung-dung-che-pham-nam-xanh-metarhizium-anisopliea-trong-phong-tru-ray-nau-hai-cay-lua-vu-mua-2009-tai-tp-ho-chi-minh-344.html",
        "Tham khảo chuyên đề kỹ thuật phòng trừ rầy nâu sinh học của Chi cục Trồng trọt & BVTV TP.HCM (TLTK [3]). Số liệu bối cảnh là kịch bản seed mô phỏng.",
    ),
}

# Each row is a scenario for testing KNN, not a measured field-trial result.
# (pest, stage, season, region, temperature, humidity, solution, density, efficacy, outcome)
HISTORY = [
    ("rice_leaf_roller", "de_nhanh", "dong_xuan", "dbscl", 27.0, 85.0, BT, 2.0, 88.0, "tot"),
    ("rice_leaf_roller", "lam_dong", "he_thu", "dbsh", 29.0, 82.0, BEAUVERIA, 2.0, 84.0, "tot"),
    ("rice_leaf_roller", "de_nhanh", "thu_dong", "duyen_hai_mien_trung", 26.0, 78.0, PARASITOID, 1.0, 80.0, "trung_binh"),
    ("rice_leaf_roller", "lam_dong", "dong_xuan", "dbscl", 30.0, 88.0, NEEM, 2.0, 82.0, "tot"),
    ("rice_leaf_roller", "tro_bong", "he_thu", "dong_nam_bo", 28.0, 75.0, "Bẫy đèn theo dõi và bắt bướm trưởng thành", 1.0, 72.0, "trung_binh"),
    ("rice_leaf_roller", "de_nhanh", "thu_dong", "dbsh", 24.0, 80.0, "Biện pháp Kỹ thuật Canh tác tổng hợp (IPM: Điều tiết nước, giảm giống, cân đối đạm, luân canh)", 1.0, 78.0, "tot"),
    ("brown_planthopper", "de_nhanh", "dong_xuan", "dbscl", 28.0, 86.0, METARHIZIUM, 2.0, 90.0, "tot"),
    ("brown_planthopper", "lam_dong", "he_thu", "dong_nam_bo", 31.0, 84.0, SK_ENSPRAY, 3.0, 82.0, "trung_binh"),
    ("brown_planthopper", "de_nhanh", "thu_dong", "dbsh", 27.0, 90.0, NEEM, 2.0, 83.0, "tot"),
    ("brown_planthopper", "tro_bong", "dong_xuan", "dbscl", 29.0, 88.0, "Bảo tồn thiên địch bắt mồi tự nhiên (Nhện sói Lycosa, Bọ xít mù xanh Cyrtorhinus, Kiến ba khoang)", 1.0, 78.0, "trung_binh"),
    ("brown_planthopper", "lam_dong", "thu_dong", "tay_nguyen", 25.0, 76.0, "Biện pháp Kỹ thuật Canh tác tổng hợp (IPM: Điều tiết nước, giảm giống, cân đối đạm, luân canh)", 2.0, 80.0, "tot"),
    ("brown_planthopper", "de_nhanh", "he_thu", "dbscl", 33.0, 92.0, "Chế phẩm thảo mộc tỏi - ớt", 3.0, 70.0, "kem"),
    ("asiatic_rice_borer", "de_nhanh", "dong_xuan", "dbsh", 25.0, 85.0, PARASITOID, 1.0, 84.0, "tot"),
    ("asiatic_rice_borer", "lam_dong", "he_thu", "dbscl", 29.0, 84.0, BT, 2.0, 86.0, "tot"),
    ("asiatic_rice_borer", "ma", "thu_dong", "dbsh", 22.0, 80.0, METARHIZIUM, 1.0, 78.0, "trung_binh"),
    ("asiatic_rice_borer", "tro_bong", "dong_xuan", "dong_nam_bo", 30.0, 87.0, "Bẫy đèn theo dõi và bắt bướm trưởng thành", 2.0, 75.0, "trung_binh"),
    ("asiatic_rice_borer", "de_nhanh", "he_thu", "dbscl", 32.0, 82.0, "Biện pháp Kỹ thuật Canh tác tổng hợp (IPM: Điều tiết nước, giảm giống, cân đối đạm, luân canh)", 1.0, 80.0, "tot"),
    ("asiatic_rice_borer", "lam_dong", "thu_dong", "duyen_hai_mien_trung", 27.0, 90.0, BEAUVERIA, 2.0, 79.0, "trung_binh"),
    ("rice_leaf_caterpillar", "de_nhanh", "dong_xuan", "dbscl", 27.5, 83.0, BT, 2.0, 90.0, "tot"),
    ("rice_leaf_caterpillar", "lam_dong", "he_thu", "dbsh", 30.0, 81.0, BEAUVERIA, 2.0, 85.0, "tot"),
    ("rice_leaf_caterpillar", "de_nhanh", "thu_dong", "dong_nam_bo", 28.0, 86.0, NEEM, 1.0, 80.0, "tot"),
    ("rice_leaf_caterpillar", "tro_bong", "dong_xuan", "dbscl", 31.0, 88.0, PARASITOID, 2.0, 78.0, "trung_binh"),
    ("rice_leaf_caterpillar", "de_nhanh", "he_thu", "tay_nguyen", 24.0, 75.0, "Bẫy đèn theo dõi và bắt bướm trưởng thành", 1.0, 72.0, "trung_binh"),
    ("rice_leaf_caterpillar", "lam_dong", "thu_dong", "dbsh", 26.0, 82.0, "Biện pháp Kỹ thuật Canh tác tổng hợp (IPM: Điều tiết nước, giảm giống, cân đối đạm, luân canh)", 2.0, 79.0, "tot"),
    ("rice_gall_midge", "de_nhanh", "dong_xuan", "dbscl", 26.5, 89.0, PARASITOID, 1.0, 82.0, "tot"),
    ("rice_gall_midge", "ma", "thu_dong", "dong_nam_bo", 27.0, 90.0, PARASITOID, 2.0, 80.0, "trung_binh"),
    ("rice_gall_midge", "de_nhanh", "he_thu", "duyen_hai_mien_trung", 30.0, 86.0, "Biện pháp Kỹ thuật Canh tác tổng hợp (IPM: Điều tiết nước, giảm giống, cân đối đạm, luân canh)", 2.0, 78.0, "trung_binh"),
    ("rice_gall_midge", "lam_dong", "dong_xuan", "dbscl", 25.0, 92.0, "Biện pháp Kỹ thuật Canh tác tổng hợp (IPM: Điều tiết nước, giảm giống, cân đối đạm, luân canh)", 1.0, 81.0, "tot"),
    ("rice_gall_midge", "ma", "he_thu", "dbsh", 32.0, 84.0, "Bảo tồn thiên địch bắt mồi tự nhiên (Nhện sói Lycosa, Bọ xít mù xanh Cyrtorhinus, Kiến ba khoang)", 2.0, 76.0, "trung_binh"),
    ("rice_gall_midge", "de_nhanh", "thu_dong", "tay_nguyen", 23.0, 78.0, "Bẫy đèn theo dõi và bắt bướm trưởng thành", 1.0, 70.0, "trung_binh"),
]

XUNG_DOT = [
    (
        SK_ENSPRAY, METARHIZIUM,
        LoaiXungDotGiaiPhap.CAM_DUNG_CHUNG, None, None,
        "Dầu khoáng có thể làm hỏng lớp ngoài và bất hoạt bào tử nấm ký sinh khi pha hoặc phun chung.",
    ),
    (
        SK_ENSPRAY, BEAUVERIA,
        LoaiXungDotGiaiPhap.CAM_DUNG_CHUNG, None, None,
        "Dầu khoáng có thể làm hỏng bào tử nấm ký sinh khi phối trộn trực tiếp; không pha/phun chung.",
    ),
    (
        METARHIZIUM, PARASITOID,
        LoaiXungDotGiaiPhap.CAN_CACH_LY, 5, METARHIZIUM,
        "Cần tách thời điểm áp dụng để hạn chế ảnh hưởng của chế phẩm nấm lên ong ký sinh được thả sau đó.",
    ),
    (
        BEAUVERIA, PARASITOID,
        LoaiXungDotGiaiPhap.CAN_CACH_LY, 5, BEAUVERIA,
        "Cần tách thời điểm áp dụng để giảm nguy cơ bào tử nấm ảnh hưởng ong ký sinh.",
    ),
    (
        SK_ENSPRAY, PARASITOID,
        LoaiXungDotGiaiPhap.CAN_CACH_LY, 5, SK_ENSPRAY,
        "Dầu khoáng có thể ảnh hưởng côn trùng có ích; hoàn tất xử lý và chờ cách ly trước khi thả ong.",
    ),
    (
        NEEM, PARASITOID,
        LoaiXungDotGiaiPhap.CAN_CACH_LY, 4, NEEM,
        "Chế phẩm Neem có thể ảnh hưởng côn trùng có ích; cần cách ly trước khi thả ong ký sinh.",
    ),
]

AHP_DEFAULT_MATRIX = [
    [1.0, 3.0, 2.0, 1.0],
    [0.333333, 1.0, 0.5, 0.333333],
    [0.5, 2.0, 1.0, 0.5],
    [1.0, 3.0, 2.0, 1.0],
]


def seed(session: Session) -> dict[str, int]:
    if len(PESTS) != 5:
        raise ValueError("Seed phải chứa đúng 5 loài sâu hại.")
    pest_labels = {row[0] for row in PESTS}
    history_counts = {
        label: sum(1 for history in HISTORY if history[0] == label)
        for label in pest_labels
    }
    if (
        len(HISTORY) < 30
        or len(HISTORY) > 40
        or any(count < 6 or count > 8 for count in history_counts.values())
        or len(LINKS) != len(set((row[0], row[1]) for row in LINKS))
    ):
        raise ValueError("Dữ liệu seed lịch sử hoặc liên kết giải pháp không hợp lệ.")
    for row in SOLUTIONS:
        if row[2] < 150000 or row[3] <= 0 or row[4] <= 0:
            raise ValueError(f"Thông số giải pháp không hợp lệ: {row[0]}")

    session.execute(delete(XungDotGiaiPhap))
    session.execute(delete(LichSuCanhTac))
    session.execute(delete(SauHaiGiaiPhap))
    session.execute(delete(SauHai))
    session.flush()

    removed_solution_names = (
        "Chế phẩm Trichoderma cải thiện đất và vùng rễ",
        "Bẫy bả chua ngọt giám sát côn trùng trưởng thành",
        "Thả vịt trong ruộng theo giai đoạn phù hợp",
        "Rút nước ruộng và vệ sinh ruộng đối với sâu phao",
    )
    session.execute(
        delete(GiaiPhapSinhHoc).where(
            GiaiPhapSinhHoc.TenGiaiPhap.in_(removed_solution_names)
        )
    )
    session.flush()

    pests: dict[str, SauHai] = {}
    for pest_id, row in enumerate(PESTS, start=1):
        (
            label, vietnamese, scientific, lifecycle, symptoms, regions, hosts,
            morphology, harm, severity,
        ) = row
        pest = SauHai(
            MaSauHai=pest_id,
            MaLopYOLO=label,
            TenTiengViet=vietnamese,
            TenKhoaHoc=scientific,
            VongDoi=lifecycle,
            TrieuChungGayHai=symptoms,
            DacDiemHinhThai=morphology,
            CachThucGayHai=harm,
            MucDoGayHai=severity,
            ThuVienAnh_JSON=[f"/static/images/pests/{label}.jpg"],
            VungPhanBo_JSON=regions,
            CayTrongBiHai_JSON=hosts,
        )
        session.add(pest)
        pests[label] = pest
    session.flush()

    solutions: dict[str, GiaiPhapSinhHoc] = {}
    for (
        name, method, cost, days, safety, description, usage, caution, basis,
    ) in SOLUTIONS:
        solution = session.scalar(
            select(GiaiPhapSinhHoc).where(GiaiPhapSinhHoc.TenGiaiPhap == name)
        )
        if solution is None:
            solution = GiaiPhapSinhHoc(TenGiaiPhap=name)
            session.add(solution)
        solution.TenGiaiPhap = name
        solution.PhuongPhapApDung = method
        solution.ChiPhiMoiHecta = cost
        solution.SoNgayTacDung = days
        solution.DiemAnToanMoiTruong = safety
        solution.mo_ta = description
        solution.cach_su_dung = usage
        solution.luu_y_khi_dung = caution
        solution.co_so_khoa_hoc = basis
        solutions[name] = solution
    session.flush()

    for label, solution_name, effectiveness in LINKS:
        if effectiveness <= 0 or label not in pests or solution_name not in solutions:
            raise ValueError(f"Liên kết sâu hại - giải pháp không hợp lệ: {label}, {solution_name}")
        session.add(
            SauHaiGiaiPhap(
                MaSauHai=pests[label].MaSauHai,
                MaGiaiPhap=solutions[solution_name].MaGiaiPhap,
                DiemHieuQua=effectiveness,
            )
        )

    links_by_pest: dict[str, list[str]] = {}
    for label, solution_name, _ in LINKS:
        links_by_pest.setdefault(label, []).append(solution_name)
    if set(links_by_pest) != pest_labels:
        raise ValueError("Mỗi loài sâu phải có danh sách giải pháp liên kết.")
    for label, solution_names in links_by_pest.items():
        if len(solution_names) < 3 or not any(
            next(row[3] for row in SOLUTIONS if row[0] == name) < 7
            for name in solution_names
        ):
            raise ValueError(f"Thiếu giải pháp hoặc giải pháp tác động nhanh cho {label}.")

    for (
        first_name, second_name, conflict_type, isolation_days, apply_first_name, reason,
    ) in XUNG_DOT:
        first_id = solutions[first_name].MaGiaiPhap
        second_id = solutions[second_name].MaGiaiPhap
        pair_id_1, pair_id_2 = sorted((first_id, second_id))
        session.add(
            XungDotGiaiPhap(
                MaGiaiPhap_1=pair_id_1,
                MaGiaiPhap_2=pair_id_2,
                LoaiXungDot=conflict_type,
                SoNgayCachLy=isolation_days,
                MaGiaiPhapLamTruoc=(
                    solutions[apply_first_name].MaGiaiPhap
                    if apply_first_name is not None
                    else None
                ),
                LyDoKhoaHoc=reason,
            )
        )

    config = session.get(CauHinhDSS, 1)
    if config is None:
        config = CauHinhDSS(MaCauHinh=1, TenCauHinh="AHP 4 tiêu chí chuẩn")
        session.add(config)
    config.MaTranSoSanh_JSON = AHP_DEFAULT_MATRIX
    config.TrongSo_JSON = {
        "mat_do": 0.3512,
        "chi_phi": 0.1089,
        "thoi_gian_hieu_qua": 0.1887,
        "an_toan_moi_truong": 0.3512,
    }

    source_notes = {
        "rice_leaf_roller": "Tham khảo mục sâu cuốn lá trong tài liệu liên kết. Giá trị điều kiện canh tác và hiệu quả ở bản ghi này là tình huống seed mô phỏng, không phải kết quả thử nghiệm thực địa.",
        "brown_planthopper": "Tham khảo tài liệu về nấm xanh và rầy nâu trong liên kết. Giá trị điều kiện canh tác và hiệu quả ở bản ghi này là tình huống seed mô phỏng, không phải kết quả thử nghiệm thực địa.",
        "asiatic_rice_borer": "Tham khảo mục sâu đục thân trong tài liệu liên kết. Giá trị điều kiện canh tác và hiệu quả ở bản ghi này là tình huống seed mô phỏng, không phải kết quả thử nghiệm thực địa.",
        "rice_leaf_caterpillar": "Tham khảo tài liệu tổng quan sâu hại lúa trong liên kết. Giá trị điều kiện canh tác và hiệu quả ở bản ghi này là tình huống seed mô phỏng, không phải kết quả thử nghiệm thực địa.",
        "rice_gall_midge": "Tham khảo mục muỗi hành trong tài liệu liên kết. Giá trị điều kiện canh tác và hiệu quả ở bản ghi này là tình huống seed mô phỏng, không phải kết quả thử nghiệm thực địa.",
    }
    for (
        label, stage, season, region, temperature, humidity, solution_name,
        density, effectiveness, outcome,
    ) in HISTORY:
        if not (15 <= temperature <= 45 and 40 <= humidity <= 100):
            raise ValueError(f"Điều kiện khí hậu seed không hợp lệ cho {label}.")
        src_url, src_note = SOLUTION_SOURCES.get(
            solution_name, (SOURCE_URLS[label], source_notes[label])
        )
        if label == "asiatic_rice_borer" and solution_name == METARHIZIUM:
            src_url = "https://chicucttbvtvhcm.gov.vn/chuyen-de-ky-thuat/ung-dung-che-pham-nam-xanh-metarhizium-anisopliea-trong-phong-tru-ray-nau-hai-cay-lua-vu-mua-2009-tai-tp-ho-chi-minh-344.html"
            src_note = "Tham khảo chuyên đề kỹ thuật ứng dụng nấm xanh sinh học của Chi cục Trồng trọt & BVTV TP.HCM (TLTK [3]). Số liệu bối cảnh là kịch bản seed mô phỏng."
        session.add(
            LichSuCanhTac(
                MaSauHai=pests[label].MaSauHai,
                GiaiDoanLua=GiaiDoanLua(stage),
                MuaVu=MuaVu(season),
                VungMien=VungMien(region),
                NhietDo=temperature,
                DoAm=humidity,
                MatDo=density,
                DiemHieuQua=effectiveness,
                NguonTrichDan=src_url,
                GhiChuTrichDan=src_note,
                MaGiaiPhapDaChon=solutions[solution_name].MaGiaiPhap,
                KetQua=KetQuaCanhTac(outcome),
            )
        )

    password = os.getenv("SEED_DEMO_PASSWORD", "admin").encode("utf-8")
    for username, email, role in (
        ("admin", "admin@example.com", VaiTroNguoiDung.ADMIN),
        ("nongdan", "nongdan@example.com", VaiTroNguoiDung.FARMER),
    ):
        user = session.scalar(
            select(NguoiDung).where(NguoiDung.TenDangNhap == username)
        )
        if user is None:
            user = NguoiDung(
                TenDangNhap=username,
                MatKhauHash=bcrypt.hashpw(password, bcrypt.gensalt()).decode("utf-8"),
                IsVerified=True,
            )
            session.add(user)
        user.Email = email
        user.VaiTro = role
        user.IsVerified = True

    session.commit()
    return {
        "SauHai": len(PESTS),
        "GiaiPhapSinhHoc": len(SOLUTIONS),
        "SauHai_GiaiPhap": len(LINKS),
        "XungDotGiaiPhap": len(XUNG_DOT),
        "CauHinhDSS": 1,
        "LichSuCanhTac": len(HISTORY),
        "NguoiDung": 2,
    }


if __name__ == "__main__":
    with SessionLocal() as db_session:
        print(seed(db_session))
