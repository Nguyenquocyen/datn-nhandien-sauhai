"""Multi-pest decision support: set cover, isolation constraints, AHP and Gower KNN."""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Mapping, Sequence
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import (
    GiaiPhapSinhHoc,
    LichSuCanhTac,
    SauHai,
    SauHaiGiaiPhap,
    XungDotGiaiPhap,
)


class DSSService:
    """Build minimal treatment plans, filter conflicts, rank them and retrieve cases."""

    RI_4 = 0.90
    CRITERIA = ("hieu_qua", "chi_phi", "thoi_gian", "an_toan")

    def analyze_multi_pest(
        self,
        db: Session,
        pest_ids: Sequence[int],
        counts_by_pest: Mapping[int, int],
        environment: Mapping[str, Any],
        pairwise_matrix: Any = None,
    ) -> dict[str, Any]:
        pest_ids = list(dict.fromkeys(int(item) for item in pest_ids))
        if not pest_ids or any(item < 1 or item > 5 for item in pest_ids):
            raise ValueError("Danh sách MaSauHai phải chứa từ 1 đến 5.")

        pests = db.scalars(select(SauHai).where(SauHai.MaSauHai.in_(pest_ids))).all()
        pest_by_id = {pest.MaSauHai: pest for pest in pests}
        if len(pest_by_id) != len(pest_ids):
            raise ValueError("Có MaSauHai không tồn tại trong cơ sở dữ liệu.")

        solution_rows = db.execute(
            select(SauHaiGiaiPhap, GiaiPhapSinhHoc, SauHai)
            .join(
                GiaiPhapSinhHoc,
                GiaiPhapSinhHoc.MaGiaiPhap == SauHaiGiaiPhap.MaGiaiPhap,
            )
            .join(SauHai, SauHai.MaSauHai == SauHaiGiaiPhap.MaSauHai)
            .where(SauHaiGiaiPhap.MaSauHai.in_(pest_ids))
        ).all()
        solutions: dict[int, dict[str, Any]] = {}
        coverage: dict[int, set[int]] = defaultdict(set)
        effectiveness: dict[tuple[int, int], float] = {}
        for link, solution, pest in solution_rows:
            sid = solution.MaGiaiPhap
            efficacy = self._positive(link.DiemHieuQua, "DiemHieuQua")
            cost = self._positive(solution.ChiPhiMoiHecta, "ChiPhiMoiHecta")
            days = self._positive(solution.SoNgayTacDung, "SoNgayTacDung")
            safety = self._positive(
                solution.DiemAnToanMoiTruong, "DiemAnToanMoiTruong"
            )
            solutions[sid] = {
                "id": sid,
                "name": solution.TenGiaiPhap,
                "cost": cost,
                "days": days,
                "safety": safety,
                "description": solution.PhuongPhapApDung,
                "mo_ta": solution.mo_ta,
                "cach_su_dung": solution.cach_su_dung,
                "luu_y_khi_dung": solution.luu_y_khi_dung,
                "co_so_khoa_hoc": solution.co_so_khoa_hoc,
            }
            coverage[sid].add(pest.MaSauHai)
            effectiveness[(sid, pest.MaSauHai)] = efficacy

        if not solutions:
            raise ValueError("Không có giải pháp phù hợp với các loài đã chọn.")

        all_db_solutions = {
            sol.MaGiaiPhap: {
                "id": sol.MaGiaiPhap,
                "name": sol.TenGiaiPhap,
                "mo_ta": sol.mo_ta,
                "cach_su_dung": sol.cach_su_dung,
                "luu_y_khi_dung": sol.luu_y_khi_dung,
                "co_so_khoa_hoc": sol.co_so_khoa_hoc,
            }
            for sol in db.scalars(select(GiaiPhapSinhHoc)).all()
        }
        all_conflict_rows = db.scalars(select(XungDotGiaiPhap)).all()

        covers = self._minimal_covers(pest_ids, coverage)
        solution_ids = set(solutions)
        conflict_rows = [
            row
            for row in all_conflict_rows
            if row.MaGiaiPhap_1 in solution_ids and row.MaGiaiPhap_2 in solution_ids
        ]
        related_incompatibilities: list[dict[str, Any]] = []
        for row in conflict_rows:
            kind = getattr(row.LoaiXungDot, "value", row.LoaiXungDot)
            if kind == "CamDungChung":
                related_incompatibilities.append(
                    {
                        "ma_giai_phap_1": row.MaGiaiPhap_1,
                        "ten_giai_phap_1": solutions[row.MaGiaiPhap_1]["name"],
                        "ma_giai_phap_2": row.MaGiaiPhap_2,
                        "ten_giai_phap_2": solutions[row.MaGiaiPhap_2]["name"],
                        "loai_xung_dot": kind,
                        "ly_do_khoa_hoc": row.LyDoKhoaHoc,
                    }
                )
        density = self._density_level(environment.get("mat_do", 1))
        clean_plans: list[dict[str, Any]] = []
        filtered_conflicts: dict[tuple[int, int], dict[str, Any]] = {}
        rejected_conflict_packages = 0
        goi_bi_loai_xung_dot: list[dict[str, Any]] = []
        for cover in covers:
            plan, blocked, cyclic = self._apply_conflicts(
                cover, solutions, conflict_rows
            )
            for item in blocked:
                filtered_conflicts[(item["ma_giai_phap_1"], item["ma_giai_phap_2"])] = item
            if not cyclic and plan is not None:
                clean_plans.append(plan)
            else:
                rejected_conflict_packages += 1
                sorted_cover = sorted(cover)
                if blocked:
                    loai_vi_pham = "CamDungChung"
                    ly_do = "; ".join(
                        dict.fromkeys(
                            item["ly_do_khoa_hoc"]
                            for item in blocked
                            if item.get("ly_do_khoa_hoc")
                        )
                    )
                else:
                    loai_vi_pham = "ChuTrinhCachLy"
                    ly_do = "Tồn tại chu trình cách ly vòng tròn giữa các biện pháp trong gói, không thể sắp lịch tuần tự."
                goi_bi_loai_xung_dot.append(
                    {
                        "ten_cac_bien_phap": [solutions[sid]["name"] for sid in sorted_cover],
                        "loai_vi_pham": loai_vi_pham,
                        "ly_do": ly_do,
                    }
                )

        density_warning = None
        rejected_density_packages = 0
        goi_bi_loai_mat_do: list[dict[str, Any]] = []
        if density == 3:
            fast_enough = []
            slow_plans = []
            for plan in clean_plans:
                if not all(solutions[sid]["days"] >= 7 for sid in plan["solution_ids"]):
                    fast_enough.append(plan)
                else:
                    slow_plans.append(plan)
            if fast_enough:
                rejected_density_packages = len(slow_plans)
                for slow_plan in slow_plans:
                    sids = slow_plan["solution_ids"]
                    total_days = int(
                        max(
                            slow_plan["start_days"].get(sid, 0) + solutions[sid]["days"]
                            for sid in sids
                        )
                    )
                    goi_bi_loai_mat_do.append(
                        {
                            "ten_cac_bien_phap": [solutions[sid]["name"] for sid in sids],
                            "tong_thoi_gian_ngay": total_days,
                            "ly_do": "Thời gian tác dụng chậm (>= 7 ngày), không ưu tiên khi mật độ dịch cao",
                        }
                    )
                clean_plans = fast_enough
            elif clean_plans:
                density_warning = (
                    "Dịch đang nặng, các biện pháp sinh học hiện có tác động chậm — "
                    "cần kết hợp theo dõi sát"
                )

        matrix = pairwise_matrix if pairwise_matrix is not None else self._default_matrix()
        weights, consistency_ratio = self._ahp_weights(matrix)
        if consistency_ratio > 0.1:
            raise ValueError(
                f"Ma trận AHP không nhất quán: CR={consistency_ratio:.6f}; yêu cầu CR <= 0.1."
            )

        baseline = (
            self._baseline_cost(pest_ids, solutions, coverage, effectiveness)
            if clean_plans
            else 0.0
        )
        fallback_warning = None
        ranking_pest_ids = pest_ids
        if not clean_plans:
            chosen_pest = max(
                pest_ids,
                key=lambda pest_id: (
                    int(counts_by_pest.get(pest_id, 0)),
                    -pest_ids.index(pest_id),
                ),
            )
            fallback_candidates = [
                {"solution_ids": [sid], "schedule": [], "start_days": {sid: 0}}
                for sid in sorted(solutions)
                if chosen_pest in coverage[sid]
            ]
            if not fallback_candidates:
                raise ValueError("Không tìm thấy giải pháp dự phòng cho loài ưu tiên.")
            clean_plans = fallback_candidates
            ranking_pest_ids = [chosen_pest]
            baseline = self._baseline_cost(
                ranking_pest_ids, solutions, coverage, effectiveness
            )
            fallback_warning = (
                f"Không có phác đồ đa loài thỏa toàn bộ ràng buộc; "
                f"đang đưa ra phương án dự phòng riêng cho {pest_by_id[chosen_pest].TenTiengViet}."
            )

        ranked_plans = self._rank_plans(
            clean_plans,
            solutions,
            ranking_pest_ids,
            effectiveness,
            weights,
            baseline,
        )
        for plan in ranked_plans:
            plan["pham_vi_loai"] = [
                pest_by_id[pest_id].TenTiengViet
                for pest_id in plan["danh_sach_ma_sau_hai"]
            ]
            pkg_ids: list[int] = []
            for sol_item in plan.get("giai_phap", []):
                sid = sol_item["ma_giai_phap"]
                pkg_ids.append(sid)
                covered_ids = [
                    pest_id
                    for pest_id in plan["danh_sach_ma_sau_hai"]
                    if (sid, pest_id) in effectiveness
                ]
                sol_item["pham_vi_loai"] = [
                    pest_by_id[pest_id].TenTiengViet for pest_id in covered_ids
                ]
            plan["ly_do_chon_tom_tat"] = self._build_plan_summary_reason(plan)
            if len(pkg_ids) <= 1:
                plan["trang_thai_phoi_hop"] = None
            elif plan.get("lich_trinh_cach_ly"):
                plan["trang_thai_phoi_hop"] = (
                    "Cần thực hiện tuần tự theo lịch cách ly bắt buộc bên dưới."
                )
            else:
                plan["trang_thai_phoi_hop"] = (
                    "Không ghi nhận xung đột sinh học — có thể áp dụng trong cùng đợt xử lý "
                    "(khuyến nghị phun riêng hoặc luân phiên từng loại, đọc kỹ nhãn sản phẩm trước khi phối trộn)."
                )
            plan["goi_y_ket_hop_va_tranh"] = self._build_combination_guidance(
                pkg_ids, all_db_solutions, all_conflict_rows
            )

        blocked_conflict_list = list(filtered_conflicts.values())
        effective_density_rejected = [] if fallback_warning else goi_bi_loai_mat_do
        funnel_stats = {
            "so_loai_xu_ly": len(pest_ids),
            "tong_luot_giai_phap_don_loai": len(solution_rows),
            "so_goi_sau_set_cover": len(covers),
            "so_goi_bi_loai_xung_dot": rejected_conflict_packages,
            "so_goi_bi_loai_mat_do": len(effective_density_rejected),
            "so_phuong_an_hop_le": len(ranked_plans),
        }
        knn = self._gower_cases(db, pest_ids, counts_by_pest, environment)
        result: dict[str, Any] = {
            "danh_sach_loai": [
                {
                    "ma_sau_hai": pest_id,
                    "ten_sau_hai": pest_by_id[pest_id].TenTiengViet,
                    "ma_lop_yolo": pest_by_id[pest_id].MaLopYOLO,
                    "so_luong": int(counts_by_pest.get(pest_id, 0)),
                }
                for pest_id in pest_ids
            ],
            "top_3_phac_do": ranked_plans[:3],
            "danh_sach_phuong_an_hop_le": ranked_plans,
            "thong_ke_pheu_loc": funnel_stats,
            "goi_bi_loai_xung_dot": goi_bi_loai_xung_dot,
            "goi_bi_loai_mat_do": effective_density_rejected,
            "trong_so_ahp": dict(zip(self.CRITERIA, weights, strict=True)),
            "cr_ahp": round(consistency_ratio, 6),
            "ma_tran_ahp": self._matrix_list(matrix),
            "baseline_chi_phi": round(baseline, 2),
            "xung_dot_da_loc": blocked_conflict_list,
            "xung_dot_da_chan_trong_goi": blocked_conflict_list,
            "khuyen_cao_tuong_ky_lien_quan": related_incompatibilities,
            "knn": knn,
        }
        if density_warning:
            result["canh_bao_mat_do_cao"] = density_warning
        if fallback_warning:
            result["canh_bao_du_phong"] = fallback_warning
        return result

    def _minimal_covers(
        self, pest_ids: Sequence[int], coverage: Mapping[int, set[int]]
    ) -> list[set[int]]:
        candidates_by_pest = {
            pest_id: [sid for sid, pests in coverage.items() if pest_id in pests]
            for pest_id in pest_ids
        }
        if any(not items for items in candidates_by_pest.values()):
            return []
        found: set[frozenset[int]] = set()

        def visit(selected: frozenset[int], covered: set[int]) -> None:
            if set(pest_ids).issubset(covered):
                found.add(selected)
                return
            next_pest = min(
                (p for p in pest_ids if p not in covered),
                key=lambda p: len(candidates_by_pest[p]),
            )
            for sid in candidates_by_pest[next_pest]:
                if sid not in selected:
                    visit(selected | {sid}, covered | coverage[sid])

        visit(frozenset(), set())
        minimal = [
            set(package)
            for package in found
            if not any(other < package for other in found)
        ]
        return sorted(minimal, key=lambda group: (len(group), tuple(sorted(group))))

    def _apply_conflicts(
        self,
        package: set[int],
        solutions: Mapping[int, Mapping[str, Any]],
        conflicts: Sequence[XungDotGiaiPhap],
    ) -> tuple[dict[str, Any] | None, list[dict[str, Any]], bool]:
        relevant = [
            row
            for row in conflicts
            if row.MaGiaiPhap_1 in package and row.MaGiaiPhap_2 in package
        ]
        blocked: list[dict[str, Any]] = []
        for row in relevant:
            kind = getattr(row.LoaiXungDot, "value", row.LoaiXungDot)
            if kind == "CamDungChung":
                blocked.append(
                    {
                        "ma_giai_phap_1": row.MaGiaiPhap_1,
                        "ten_giai_phap_1": solutions[row.MaGiaiPhap_1]["name"],
                        "ma_giai_phap_2": row.MaGiaiPhap_2,
                        "ten_giai_phap_2": solutions[row.MaGiaiPhap_2]["name"],
                        "loai_xung_dot": kind,
                        "ly_do_khoa_hoc": row.LyDoKhoaHoc,
                    }
                )
        if blocked:
            return None, blocked, False

        edges: list[dict[str, Any]] = []
        null_order_edges: list[XungDotGiaiPhap] = []
        for row in relevant:
            kind = getattr(row.LoaiXungDot, "value", row.LoaiXungDot)
            if kind != "CanCachLy":
                continue
            left, right = row.MaGiaiPhap_1, row.MaGiaiPhap_2
            if row.MaGiaiPhapLamTruoc is not None:
                first = row.MaGiaiPhapLamTruoc
                if first not in {left, right}:
                    raise ValueError(
                        f"MaGiaiPhapLamTruoc không thuộc cặp xung đột {left}/{right}."
                    )
                second = right if first == left else left
                edges.append(self._edge(first, second, row, solutions))
            else:
                null_order_edges.append(row)
        if self._has_cycle(package, edges):
            return None, blocked, True

        for row in null_order_edges:
            left, right = row.MaGiaiPhap_1, row.MaGiaiPhap_2
            if self._reachable(edges, left, right):
                first, second = left, right
            elif self._reachable(edges, right, left):
                first, second = right, left
            else:
                left_days, right_days = solutions[left]["days"], solutions[right]["days"]
                first, second = (
                    (left, right)
                    if left_days > right_days or (left_days == right_days and left < right)
                    else (right, left)
                )
            edges.append(self._edge(first, second, row, solutions))
            if self._has_cycle(package, edges):
                return None, blocked, True

        starts = self._start_days(package, edges)
        schedule = [
            {
                "lam_truoc_ten": solutions[edge["from"]]["name"],
                "lam_sau_ten": solutions[edge["to"]]["name"],
                "so_ngay_cach_ly": edge["days"],
                "ly_do": edge["reason"],
                "ngay_bat_dau_sau": starts[edge["to"]],
            }
            for edge in edges
        ]
        return {
            "solution_ids": sorted(package),
            "schedule": schedule,
            "start_days": starts,
        }, blocked, False

    @staticmethod
    def _edge(
        first: int,
        second: int,
        row: XungDotGiaiPhap,
        solutions: Mapping[int, Mapping[str, Any]],
    ) -> dict[str, Any]:
        return {
            "from": first,
            "to": second,
            "days": int(row.SoNgayCachLy),
            "reason": row.LyDoKhoaHoc,
        }

    @staticmethod
    def _reachable(edges: Sequence[Mapping[str, Any]], start: int, target: int) -> bool:
        adjacency: dict[int, list[int]] = defaultdict(list)
        for edge in edges:
            adjacency[edge["from"]].append(edge["to"])
        pending, visited = [start], set()
        while pending:
            node = pending.pop()
            if node == target:
                return True
            if node not in visited:
                visited.add(node)
                pending.extend(adjacency[node])
        return False

    def _has_cycle(
        self, nodes: set[int], edges: Sequence[Mapping[str, Any]]
    ) -> bool:
        indegree = {node: 0 for node in nodes}
        adjacency: dict[int, list[int]] = defaultdict(list)
        for edge in edges:
            adjacency[edge["from"]].append(edge["to"])
            indegree[edge["to"]] += 1
        ready = [node for node, degree in indegree.items() if degree == 0]
        visited = 0
        while ready:
            node = ready.pop()
            visited += 1
            for target in adjacency[node]:
                indegree[target] -= 1
                if indegree[target] == 0:
                    ready.append(target)
        return visited != len(nodes)

    def _start_days(
        self, nodes: set[int], edges: Sequence[Mapping[str, Any]]
    ) -> dict[int, int]:
        indegree = {node: 0 for node in nodes}
        adjacency: dict[int, list[Mapping[str, Any]]] = defaultdict(list)
        for edge in edges:
            adjacency[edge["from"]].append(edge)
            indegree[edge["to"]] += 1
        starts = {node: 0 for node in nodes}
        ready = [node for node, degree in indegree.items() if degree == 0]
        while ready:
            node = ready.pop()
            for edge in adjacency[node]:
                target = edge["to"]
                starts[target] = max(starts[target], starts[node] + edge["days"])
                indegree[target] -= 1
                if indegree[target] == 0:
                    ready.append(target)
        return starts

    def _rank_plans(
        self,
        plans: Sequence[Mapping[str, Any]],
        solutions: Mapping[int, Mapping[str, Any]],
        pest_ids: Sequence[int],
        effectiveness: Mapping[tuple[int, int], float],
        weights: Sequence[float],
        baseline: float,
    ) -> list[dict[str, Any]]:
        metrics = []
        for plan in plans:
            ids = plan["solution_ids"]
            eff = sum(
                max(effectiveness.get((sid, pest_id), 0.0) for sid in ids)
                for pest_id in pest_ids
            ) / len(pest_ids)
            cost = sum(solutions[sid]["cost"] for sid in ids)
            days = max(
                plan["start_days"].get(sid, 0) + solutions[sid]["days"]
                for sid in ids
            )
            safety = min(solutions[sid]["safety"] for sid in ids)
            metrics.append((plan, eff, cost, days, safety))
        columns = [
            [row[1] for row in metrics],
            [1 / row[2] for row in metrics],
            [1 / row[3] for row in metrics],
            [row[4] for row in metrics],
        ]
        normalized = [
            [value / sum(column) for value in column] for column in columns
        ]
        results = []
        for index, (plan, eff, cost, days, safety) in enumerate(metrics):
            score = sum(weights[col] * normalized[col][index] for col in range(4))
            saving = round(baseline - cost, 2)
            result: dict[str, Any] = {
                "giai_phap": [
                    {
                        "ma_giai_phap": sid,
                        "ten_giai_phap": solutions[sid]["name"],
                        "so_ngay_tac_dung": int(solutions[sid]["days"]),
                        "chi_phi_moi_hecta": round(solutions[sid]["cost"], 2),
                        "diem_an_toan_moi_truong": round(solutions[sid]["safety"], 2),
                        "phuong_phap_ap_dung": solutions[sid]["description"],
                        "mo_ta": solutions[sid].get("mo_ta"),
                        "cach_su_dung": solutions[sid].get("cach_su_dung"),
                        "luu_y_khi_dung": solutions[sid].get("luu_y_khi_dung"),
                        "co_so_khoa_hoc": solutions[sid].get("co_so_khoa_hoc"),
                    }
                    for sid in plan["solution_ids"]
                ],
                "danh_sach_ma_sau_hai": list(pest_ids),
                "diem_hieu_qua_trung_binh": round(eff, 2),
                "tong_chi_phi": round(cost, 2),
                "thoi_gian_phat_huy_toi_da": int(days),
                "diem_an_toan_sinh_thai": round(safety, 2),
                "lich_trinh_cach_ly": plan["schedule"],
                "diem_tieu_chi": {
                    "hieu_qua": round(normalized[0][index], 6),
                    "chi_phi": round(normalized[1][index], 6),
                    "thoi_gian": round(normalized[2][index], 6),
                    "an_toan": round(normalized[3][index], 6),
                },
                "diem_ahp": round(score, 6),
                "hien_thi_tiet_kiem": len(pest_ids) > 1,
            }
            if len(pest_ids) > 1:
                if saving > 0:
                    result["tiet_kiem"] = {
                        "so_tien": saving,
                        "phan_tram": round(saving / baseline * 100, 1),
                    }
                elif saving < 0:
                    result["chi_phi_tang_them"] = (
                        f"Tăng thêm {abs(saving):,.0f} đ/ha để đạt an toàn sinh thái tối đa"
                    )
                else:
                    result["tiet_kiem"] = {"so_tien": 0, "phan_tram": 0}
            results.append(result)
        results.sort(
            key=lambda x: (
                -round(x["diem_ahp"], 6),
                -x["diem_hieu_qua_trung_binh"],
                x["tong_chi_phi"],
            )
        )
        for rank, item in enumerate(results, start=1):
            item["xep_hang"] = rank
            item["hang"] = rank
            item["thuoc_top_3"] = rank <= 3
            item["ghi_chu_pha_hoa"] = None

        for idx in range(len(results) - 1):
            cur_item = results[idx]
            next_item = results[idx + 1]
            cur_score = float(cur_item["diem_ahp"])
            next_score = float(next_item["diem_ahp"])
            if round(cur_score, 4) == round(next_score, 4):
                if round(cur_score, 6) > round(next_score, 6):
                    cur_item["ghi_chu_pha_hoa"] = (
                        f"Điểm AHP chính xác cao hơn ({cur_score:.6f} vs {next_score:.6f})"
                    )
                elif round(cur_score, 6) == round(next_score, 6):
                    hq_cur = float(cur_item["diem_hieu_qua_trung_binh"])
                    hq_next = float(next_item["diem_hieu_qua_trung_binh"])
                    if hq_cur > hq_next:
                        cur_item["ghi_chu_pha_hoa"] = (
                            f"Phá hòa nhờ hiệu quả trung bình cao hơn ({hq_cur:.2f} vs {hq_next:.2f})"
                        )
                    else:
                        cur_item["ghi_chu_pha_hoa"] = "Phá hòa nhờ chi phí thấp hơn"
        return results

    @staticmethod
    def _build_plan_summary_reason(plan: Mapping[str, Any]) -> str:
        so_loai = len(plan.get("danh_sach_ma_sau_hai") or [])
        eff = float(plan.get("diem_hieu_qua_trung_binh") or 0)
        days = int(plan.get("thoi_gian_phat_huy_toi_da") or 0)
        safety = float(plan.get("diem_an_toan_sinh_thai") or 0)
        saving_info = plan.get("tiet_kiem")
        if (
            so_loai > 1
            and isinstance(saving_info, Mapping)
            and float(saving_info.get("so_tien") or 0) > 0
        ):
            return (
                f"Bao phủ cả {so_loai} loài (hiệu quả TB {eff:.2f}/10), "
                f"tiết kiệm {saving_info['phan_tram']}% chi phí so với đánh lẻ, "
                f"phát huy trong {days} ngày, an toàn {safety:.1f}/10."
            )
        if so_loai > 1:
            return (
                f"Bao phủ cả {so_loai} loài (hiệu quả TB {eff:.2f}/10), "
                f"phát huy trong {days} ngày, độ an toàn sinh thái đạt {safety:.1f}/10."
            )
        target_name = (plan.get("pham_vi_loai") or ["loài mục tiêu"])[0]
        return (
            f"Đặc trị {target_name} (hiệu quả {eff:.2f}/10), "
            f"phát huy trong {days} ngày, độ an toàn sinh thái đạt {safety:.1f}/10."
        )

    @staticmethod
    def _build_combination_guidance(
        pkg_ids: Sequence[int],
        all_solutions_map: Mapping[int, Mapping[str, Any]],
        all_conflicts: Sequence[XungDotGiaiPhap],
    ) -> dict[str, Any]:
        pkg_set = {int(sid) for sid in pkg_ids}
        conflicting_external_ids: set[int] = set()
        can_gian_ngay: list[dict[str, Any]] = []
        tuyet_doi_tranh: list[dict[str, Any]] = []

        for row in all_conflicts:
            s1, s2 = int(row.MaGiaiPhap_1), int(row.MaGiaiPhap_2)
            in1, in2 = (s1 in pkg_set), (s2 in pkg_set)
            if in1 == in2:
                continue
            in_id = s1 if in1 else s2
            out_id = s2 if in1 else s1
            if in_id not in all_solutions_map or out_id not in all_solutions_map:
                continue
            conflicting_external_ids.add(out_id)
            kind = getattr(row.LoaiXungDot, "value", row.LoaiXungDot)
            in_name = all_solutions_map[in_id]["name"]
            out_name = all_solutions_map[out_id]["name"]
            if kind == "CanCachLy":
                can_gian_ngay.append(
                    {
                        "ma_trong_goi": in_id,
                        "ten_trong_goi": in_name,
                        "ma_ngoai_goi": out_id,
                        "ten_ngoai_goi": out_name,
                        "ten_giai_phap_1": all_solutions_map[s1]["name"],
                        "ten_giai_phap_2": all_solutions_map[s2]["name"],
                        "so_ngay_cach_ly": int(row.SoNgayCachLy or 0),
                        "ly_do": row.LyDoKhoaHoc,
                        "ly_do_khoa_hoc": row.LyDoKhoaHoc,
                    }
                )
            elif kind == "CamDungChung":
                tuyet_doi_tranh.append(
                    {
                        "ma_trong_goi": in_id,
                        "ten_trong_goi": in_name,
                        "ma_ngoai_goi": out_id,
                        "ten_ngoai_goi": out_name,
                        "ten_giai_phap_1": all_solutions_map[s1]["name"],
                        "ten_giai_phap_2": all_solutions_map[s2]["name"],
                        "ly_do": row.LyDoKhoaHoc,
                        "ly_do_khoa_hoc": row.LyDoKhoaHoc,
                    }
                )

        foundation_order = ("IPM", "Bảo tồn thiên địch", "Bẫy đèn")
        priority_foundation_ids: list[int] = []
        for keyword in foundation_order:
            for sid, sdata in all_solutions_map.items():
                if (
                    sid not in pkg_set
                    and sid not in conflicting_external_ids
                    and sid not in priority_foundation_ids
                    and keyword.casefold() in str(sdata.get("name", "")).casefold()
                ):
                    priority_foundation_ids.append(sid)
        if not priority_foundation_ids:
            priority_foundation_ids = [
                sid
                for sid in sorted(all_solutions_map)
                if sid not in pkg_set and sid not in conflicting_external_ids
            ][:3]

        return {
            "co_the_ket_hop_ho_tro": [
                all_solutions_map[sid]["name"] for sid in priority_foundation_ids
            ],
            "can_gian_ngay_neu_dung_kem": can_gian_ngay,
            "tuyet_doi_tranh_pha_chung": tuyet_doi_tranh,
        }

    @staticmethod
    def _baseline_cost(
        pest_ids: Sequence[int],
        solutions: Mapping[int, Mapping[str, Any]],
        coverage: Mapping[int, set[int]],
        effectiveness: Mapping[tuple[int, int], float],
    ) -> float:
        total = 0.0
        for pest_id in pest_ids:
            candidates = [
                sid for sid, pests in coverage.items() if pest_id in pests
            ]
            best = max(
                candidates,
                key=lambda sid: (
                    effectiveness[(sid, pest_id)],
                    -solutions[sid]["cost"],
                ),
            )
            total += solutions[best]["cost"]
        return total

    def _gower_cases(
        self,
        db: Session,
        pest_ids: Sequence[int],
        counts_by_pest: Mapping[int, int],
        environment: Mapping[str, Any],
    ) -> list[dict[str, Any]]:
        rows = db.execute(
            select(LichSuCanhTac, SauHai, GiaiPhapSinhHoc)
            .join(SauHai, SauHai.MaSauHai == LichSuCanhTac.MaSauHai)
            .outerjoin(
                GiaiPhapSinhHoc,
                GiaiPhapSinhHoc.MaGiaiPhap == LichSuCanhTac.MaGiaiPhapDaChon,
            )
            .where(LichSuCanhTac.MaSauHai.in_(pest_ids))
        ).all()
        groups: dict[int, list[dict[str, Any]]] = defaultdict(list)
        for history, pest, solution in rows:
            distance = self._gower_distance(environment, history)
            groups[pest.MaSauHai].append(
                {
                    "ma_lich_su": history.MaLichSu,
                    "ma_sau_hai": pest.MaSauHai,
                    "ten_sau_hai": pest.TenTiengViet,
                    "ten_giai_phap": solution.TenGiaiPhap if solution else "Chưa ghi nhận",
                    "similarity_percent": round((1 - distance) * 100, 1),
                    "nguon_trich_dan": history.NguonTrichDan,
                    "ghi_chu_trich_dan": history.GhiChuTrichDan,
                    "ket_qua": self._enum_value(history.KetQua),
                    "nhiet_do": float(history.NhietDo),
                    "do_am": float(history.DoAm),
                    "mat_do": self._density_level(history.MatDo),
                }
            )
        for items in groups.values():
            items.sort(key=lambda item: item["similarity_percent"], reverse=True)
        order = sorted(
            pest_ids,
            key=lambda pest_id: (-int(counts_by_pest.get(pest_id, 0)), pest_ids.index(pest_id)),
        )
        selected = []
        while len(selected) < 3:
            added = False
            for pest_id in order:
                if len(selected) == 3:
                    break
                items = groups.get(pest_id, [])
                if items:
                    selected.append(items.pop(0))
                    added = True
            if not added:
                break
        return selected

    def _gower_distance(self, current: Mapping[str, Any], history: Any) -> float:
        numeric = (
            self._normalized(current.get("nhiet_do"), 15, 45)
            - self._normalized(self._read(history, "NhietDo"), 15, 45),
            self._normalized(current.get("do_am"), 40, 100)
            - self._normalized(self._read(history, "DoAm"), 40, 100),
            self._normalized(self._density_level(current.get("mat_do", 1)), 1, 3)
            - self._normalized(self._density_level(self._read(history, "MatDo")), 1, 3),
        )
        categorical = (
            self._category_distance(
                current.get("giai_doan_lua"), self._read(history, "GiaiDoanLua")
            ),
            self._category_distance(
                current.get("mua_vu"), self._read(history, "MuaVu")
            ),
        )
        distance = (sum(abs(value) for value in numeric) + sum(categorical)) / 5
        return min(1.0, distance)

    @staticmethod
    def _normalized(value: Any, minimum: float, maximum: float) -> float:
        try:
            number = float(value)
        except (TypeError, ValueError):
            number = minimum
        return (min(maximum, max(minimum, number)) - minimum) / (maximum - minimum)

    @staticmethod
    def _category_distance(left: Any, right: Any) -> int:
        return int(str(getattr(left, "value", left) or "").strip().casefold()
                   != str(getattr(right, "value", right) or "").strip().casefold())

    @staticmethod
    def _density_level(value: Any) -> int:
        if isinstance(value, str):
            normalized = value.strip().casefold()
            labels = {
                "thấp": 1,
                "thap": 1,
                "trung bình": 2,
                "trung_binh": 2,
                "cao": 3,
            }
            if normalized in labels:
                return labels[normalized]
            try:
                value = float(normalized)
            except ValueError:
                return 1
        try:
            return min(3, max(1, round(float(value))))
        except (TypeError, ValueError):
            return 1

    @staticmethod
    def _positive(value: Any, field: str) -> float:
        number = float(value)
        if not math.isfinite(number) or number <= 0:
            raise ValueError(f"{field} phải là số dương.")
        return number

    @classmethod
    def _ahp_weights(cls, value: Any) -> tuple[list[float], float]:
        matrix = cls._matrix_list(value)
        if len(matrix) != 4 or any(len(row) != 4 for row in matrix):
            raise ValueError("Ma trận AHP phải có kích thước 4x4.")
        if any(not math.isfinite(item) or item <= 0 for row in matrix for item in row):
            raise ValueError("Các giá trị ma trận AHP phải hữu hạn và dương.")
        for row in range(4):
            if not math.isclose(matrix[row][row], 1.0, rel_tol=1e-5, abs_tol=1e-5):
                raise ValueError("Các phần tử đường chéo của ma trận AHP phải bằng 1.")
            for column in range(row + 1, 4):
                if not (1 / 9 <= matrix[row][column] <= 9):
                    raise ValueError("Giá trị so sánh AHP phải nằm trong khoảng 1/9 đến 9.")
                if not math.isclose(
                    matrix[row][column] * matrix[column][row],
                    1.0,
                    rel_tol=1e-3,
                    abs_tol=1e-3,
                ):
                    raise ValueError("Ma trận AHP phải có tính đối xứng nghịch đảo.")
        geometric = [
            math.prod(row) ** 0.25
            for row in matrix
        ]
        total = sum(geometric)
        weights = [value / total for value in geometric]
        lambda_max = sum(
            sum(matrix[row][column] * weights[column] for column in range(4))
            / weights[row]
            for row in range(4)
        ) / 4
        ci = (lambda_max - 4) / 3
        cr = max(0.0, ci / cls.RI_4)
        return weights, cr

    @staticmethod
    def _matrix_list(value: Any) -> list[list[float]]:
        if isinstance(value, Mapping):
            value = value.get("matrix", value.get("MaTranSoSanh_JSON"))
        if not isinstance(value, Sequence) or isinstance(value, (str, bytes)):
            raise ValueError("Ma trận AHP phải là danh sách 4x4.")
        try:
            return [[float(cell) for cell in row] for row in value]
        except (TypeError, ValueError) as exc:
            raise ValueError("Ma trận AHP chứa giá trị không hợp lệ.") from exc

    @staticmethod
    def _default_matrix() -> list[list[float]]:
        return [[1.0 if row == column else 1.0 for column in range(4)] for row in range(4)]

    @staticmethod
    def _enum_value(value: Any) -> Any:
        return getattr(value, "value", value)

    @staticmethod
    def _read(item: Any, field: str, default: Any = None) -> Any:
        if isinstance(item, Mapping):
            return item.get(field, default)
        return getattr(item, field, default)

    # Compatibility helpers retained for callers of the previous DSS API.
    def calculate_pairwise_ahp(
        self, comparisons: Sequence[float], ma_lop_yolo: str, db: Session
    ) -> dict[str, Any]:
        if len(comparisons) != 6:
            raise ValueError("AHP cần đúng 6 giá trị so sánh.")
        matrix = [[1.0 if i == j else 0.0 for j in range(4)] for i in range(4)]
        for value, (row, column) in zip(
            comparisons, ((0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)), strict=True
        ):
            number = float(value)
            if not math.isfinite(number) or not (1 / 9 <= number <= 9):
                raise ValueError("Mỗi giá trị AHP phải nằm trong khoảng 1/9 đến 9.")
            matrix[row][column] = number
            matrix[column][row] = 1 / number
        weights, cr = self._ahp_weights(matrix)
        if cr > 0.1:
            raise ValueError(f"Ma trận AHP không nhất quán (CR={cr:.3f}).")
        pest = db.scalar(select(SauHai).where(SauHai.MaLopYOLO == ma_lop_yolo))
        if pest is None:
            raise ValueError(f"Không tìm thấy loài sâu '{ma_lop_yolo}'.")
        dss = self.analyze_multi_pest(
            db,
            [pest.MaSauHai],
            {pest.MaSauHai: 1},
            {"mat_do": 1, "nhiet_do": 25, "do_am": 70, "giai_doan_lua": "", "mua_vu": ""},
            matrix,
        )
        return {
            "matrix": matrix,
            "cr": round(cr, 6),
            "weights": dict(zip(self.CRITERIA, weights)),
            "ranking": dss["top_3_phac_do"],
        }

    def calculate_density(self, total_bounding_boxes: int, quy_mo_dien_tich: Any) -> dict[str, Any]:
        if total_bounding_boxes == 0:
            return {
                "mat_do": None,
                "value": None,
                "canh_bao": "Không phát hiện",
                "severity": "Không phát hiện",
                "don_vi": "đối tượng/đơn vị diện tích",
            }
        try:
            area = float(str(quy_mo_dien_tich).split()[0].replace(",", "."))
        except (TypeError, ValueError):
            area = 1.0
        if total_bounding_boxes < 0 or area <= 0:
            raise ValueError("Số lượng đối tượng và diện tích phải hợp lệ.")
        density = total_bounding_boxes / area
        severity = "Nhẹ" if density <= 1 else "Trung bình" if density <= 3 else "Nặng"
        return {"mat_do": density, "value": density, "severity": severity, "canh_bao": severity}

    def calculate_ahp_ranking(
        self,
        ma_tran_json: Any,
        danh_sach_giai_phap: Sequence[Any],
        *,
        total_bounding_boxes: int = 0,
        quy_mo_dien_tich: Any = None,
    ) -> dict[str, Any]:
        weights, cr = self._ahp_weights(ma_tran_json)
        if cr > 0.1:
            raise ValueError(f"Ma trận AHP không nhất quán (CR={cr:.6f}).")
        if not danh_sach_giai_phap:
            return {
                **self.calculate_density(total_bounding_boxes, quy_mo_dien_tich),
                "trong_so": dict(zip(self.CRITERIA, weights)),
                "consistency_index": None,
                "consistency_ratio": cr,
                "xep_hang": [],
                "giai_thich_top_1": "Không có phương án phù hợp trong cơ sở dữ liệu.",
            }
        density = self.calculate_density(total_bounding_boxes, quy_mo_dien_tich)
        if density["severity"] == "Không phát hiện":
            return {
                **density,
                "trong_so": dict(zip(self.CRITERIA, weights)),
                "consistency_index": None,
                "consistency_ratio": cr,
                "xep_hang": [],
                "giai_thich_top_1": "Không phát hiện đối tượng sâu hại nên không xếp hạng giải pháp.",
            }
        unique_items = {}
        for item in danh_sach_giai_phap:
            unique_items[self._read(item, "MaGiaiPhap")] = item
        items = list(unique_items.values())
        raw_columns = [
            [
                self._positive(self._read(item, "DiemHieuQua", 1), "DiemHieuQua")
                for item in items
            ],
            [
                1 / self._positive(self._read(item, "ChiPhiMoiHecta", 1), "ChiPhiMoiHecta")
                for item in items
            ],
            [
                1 / self._positive(self._read(item, "SoNgayTacDung", 1), "SoNgayTacDung")
                for item in items
            ],
            [
                self._positive(
                    self._read(item, "DiemAnToanMoiTruong", 1),
                    "DiemAnToanMoiTruong",
                )
                for item in items
            ],
        ]
        normalized = [
            [value / sum(column) for value in column] for column in raw_columns
        ]
        ranked = []
        for index, item in enumerate(items):
            ranked.append(
                {
                    "ma_giai_phap": self._read(item, "MaGiaiPhap"),
                    "ten_giai_phap": self._read(item, "TenGiaiPhap"),
                    "diem_tieu_chi": {
                        self.CRITERIA[criterion]: normalized[criterion][index]
                        for criterion in range(4)
                    },
                    "diem_ahp": sum(
                        weights[criterion] * normalized[criterion][index]
                        for criterion in range(4)
                    ),
                }
            )
        ranked.sort(key=lambda item: item["diem_ahp"], reverse=True)
        for rank, item in enumerate(ranked, 1):
            item["xep_hang"] = rank
        return {
            **density,
            "xep_hang": ranked,
            "consistency_index": None,
            "consistency_ratio": cr,
            "trong_so": dict(zip(self.CRITERIA, weights)),
            "giai_thich_top_1": f"Chọn {ranked[0]['ten_giai_phap']} theo điểm AHP cao nhất.",
        }

    def find_similar_cases(
        self,
        current_env: Mapping[str, Any] | Any,
        historical_data: Sequence[Mapping[str, Any] | Any],
        *,
        top_k: int = 5,
    ) -> list[dict[str, Any]]:
        def get(obj: Any, key: str, default: Any = None) -> Any:
            return self._read(obj, key, default)
        rows = []
        for item in historical_data:
            distance = self._gower_distance(
                {
                    "nhiet_do": get(current_env, "NhietDo"),
                    "do_am": get(current_env, "DoAm"),
                    "mat_do": get(current_env, "MatDo", 1),
                    "giai_doan_lua": get(current_env, "GiaiDoanLua"),
                    "mua_vu": get(current_env, "MuaVu"),
                },
                item,
            )
            rows.append(
                {
                    "ma_lich_su": get(item, "MaLichSu"),
                    "ma_sau_hai": get(item, "MaSauHai"),
                    "ma_lop_yolo": get(item, "ma_lop_yolo"),
                    "giai_doan_lua": get(item, "GiaiDoanLua"),
                    "mua_vu": get(item, "MuaVu"),
                    "nhiet_do": get(item, "NhietDo"),
                    "do_am": get(item, "DoAm"),
                    "mat_do": get(item, "MatDo"),
                    "ma_giai_phap_da_chon": get(item, "MaGiaiPhapDaChon"),
                    "giai_phap": get(item, "ten_giai_phap", "Chưa ghi nhận"),
                    "ten_sau_hai": get(item, "ten_sau_hai", ""),
                    "ten_giai_phap": get(item, "ten_giai_phap", "Chưa ghi nhận"),
                    "similarity_percent": round((1 - distance) * 100, 1),
                    "do_tuong_dong": round(1 - distance, 6),
                    "similarity": f"{(1 - distance) * 100:.1f}%",
                    "nguon_trich_dan": get(item, "NguonTrichDan"),
                    "ghi_chu_trich_dan": get(item, "GhiChuTrichDan"),
                    "diem_hieu_qua": get(item, "DiemHieuQua"),
                    "diem_hieu_qua_thuc_te": get(item, "DiemHieuQua"),
                    "ket_qua": self._enum_value(get(item, "KetQua")),
                }
            )
        return sorted(rows, key=lambda row: row["similarity_percent"], reverse=True)[:top_k]
