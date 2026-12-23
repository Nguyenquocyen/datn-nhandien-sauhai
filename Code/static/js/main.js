(function () {
    "use strict";

    const MAX_BATCH_IMAGES = 10;
    const MAX_CANVAS_EDGE = 1280;
    const JPEG_QUALITY = 0.85;

    const SPECIES_BY_CLASS_ID = {
        0: { ma_sau_hai: 1, ma_lop_yolo: "rice_leaf_roller", ten_tieng_viet: "Sâu cuốn lá nhỏ", ten_khoa_hoc: "Cnaphalocrocis medinalis" },
        1: { ma_sau_hai: 2, ma_lop_yolo: "brown_planthopper", ten_tieng_viet: "Rầy nâu", ten_khoa_hoc: "Nilaparvata lugens" },
        2: { ma_sau_hai: 3, ma_lop_yolo: "asiatic_rice_borer", ten_tieng_viet: "Sâu đục thân 5 vạch", ten_khoa_hoc: "Chilo suppressalis" },
        3: { ma_sau_hai: 4, ma_lop_yolo: "rice_leaf_caterpillar", ten_tieng_viet: "Sâu cuốn lá lớn", ten_khoa_hoc: "Marasmia patnalis / Parnara guttata" },
        4: { ma_sau_hai: 5, ma_lop_yolo: "rice_gall_midge", ten_tieng_viet: "Muỗi hành / Sâu năn", ten_khoa_hoc: "Orseolia oryzae" },
    };

    const SPECIES_BY_YOLO = Object.values(SPECIES_BY_CLASS_ID).reduce((acc, item) => {
        acc[item.ma_lop_yolo] = item;
        return acc;
    }, {});

    const SPECIES_BY_PEST_ID = Object.values(SPECIES_BY_CLASS_ID).reduce((acc, item) => {
        acc[item.ma_sau_hai] = item;
        return acc;
    }, {});

    const pestDisplayNames = {
        rice_leaf_roller: "Sâu cuốn lá nhỏ",
        brown_planthopper: "Rầy nâu",
        asiatic_rice_borer: "Sâu đục thân 5 vạch",
        rice_leaf_caterpillar: "Sâu cuốn lá lớn",
        rice_gall_midge: "Muỗi hành / Sâu năn",
    };

    const pestSummaries = {
        rice_leaf_roller: {
            info: "Sâu non cuốn lá và ăn nhu mô xanh của lá lúa, làm lá bạc trắng và giảm quang hợp.",
            action: "Thăm ruộng thường xuyên; bảo vệ thiên địch và ưu tiên chế phẩm sinh học (Bt, nấm trắng, ong ký sinh) khi sâu tuổi nhỏ.",
        },
        brown_planthopper: {
            info: "Rầy nâu (Nilaparvata lugens) chích hút nhựa ở gốc lúa, có thể gây cháy rầy và truyền bệnh virus.",
            action: "Giữ mật độ gieo sạ hợp lý, điều tiết nước; ưu tiên bảo vệ thiên địch và dùng nấm xanh Metarhizium khi cần.",
        },
        asiatic_rice_borer: {
            info: "Sâu đục thân 5 vạch đục mô thân làm đứt mạch dẫn, gây héo dảnh hoặc bông bạc khi lúa trổ.",
            action: "Theo dõi ổ trứng và cao điểm bướm bằng bẫy đèn; thả ong ký sinh trứng và áp dụng IPM.",
        },
        rice_leaf_caterpillar: {
            info: "Sâu cuốn lá lớn cuốn hoặc gập nhiều lá và cắn khuyết phiến lá, thường gây hại giai đoạn đẻ nhánh.",
            action: "Kiểm tra tán lá; bảo tồn ong ký sinh và dùng chế phẩm Bt hoặc nấm trắng Beauveria khi sâu còn non.",
        },
        rice_gall_midge: {
            info: "Muỗi hành / Sâu năn làm bẹ lúa phình thành dạng cọng hành, tạo chồi vô hiệu không trổ bông.",
            action: "Theo dõi ruộng giai đoạn mạ - đẻ nhánh; bảo vệ ong ký sinh Platygaster và quản lý dinh dưỡng cân đối.",
        },
    };

    const CRITERIA_LABELS = {
        hieu_qua: "Hiệu quả",
        mat_do: "Hiệu quả",
        chi_phi: "Chi phí",
        thoi_gian: "Thời gian",
        thoi_gian_hieu_qua: "Thời gian",
        an_toan: "An toàn sinh thái",
        an_toan_moi_truong: "An toàn sinh thái",
    };

    const state = {
        batchItems: [],
        nextBatchId: 1,
        selectedSpeciesIds: new Set(),
        seenSpeciesIds: new Set(),
        finalizedSession: null,
        analysis: null,
        chatThreadId: null,
        historyItems: [],
        dictionaryCatalog: [],
        deferredInstallPrompt: null,
    };

    const $ = (selector) => document.querySelector(selector);
    const setText = (selector, value) => {
        const element = $(selector);
        if (element) element.textContent = value;
    };
    const authHeaders = () => {
        const token = localStorage.getItem("auth_token");
        return token ? { Authorization: `Bearer ${token}` } : {};
    };

    function escapeHtml(value) {
        return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;",
        }[ch]));
    }

    function safeHttpUrl(value) {
        try {
            const url = new URL(String(value));
            return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
        } catch {
            return "";
        }
    }

    function formatCurrency(amount) {
        const num = Number(amount);
        if (!Number.isFinite(num)) return "-";
        return num.toLocaleString("vi-VN");
    }

    function formatCongCost(amountPerHa) {
        const num = Number(amountPerHa);
        if (!Number.isFinite(num) || num <= 0) return "";
        return formatCurrency(Math.round(num / 10));
    }

    function renderSafeMarkdown(rawText) {
        const text = String(rawText ?? "");
        if (!text) return "";
        try {
            if (window.marked && typeof window.marked.parse === "function") {
                const rawHtml = window.marked.parse(text, { breaks: true, gfm: true });
                if (window.DOMPurify && typeof window.DOMPurify.sanitize === "function") {
                    return window.DOMPurify.sanitize(rawHtml);
                }
            }
        } catch {
            // Fallback to safe basic markdown formatter below
        }
        let html = escapeHtml(text);
        html = html.replace(/^###\s+(.+)$/gm, "<h4>$1</h4>");
        html = html.replace(/^##\s+(.+)$/gm, "<h3>$1</h3>");
        html = html.replace(/^#\s+(.+)$/gm, "<h3>$1</h3>");
        html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
        html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
        const lines = html.split("\n");
        const out = [];
        let inList = false;
        for (const line of lines) {
            const trimmed = line.trim();
            if (/^[-*•]\s+/.test(trimmed)) {
                if (!inList) {
                    out.push("<ul>");
                    inList = true;
                }
                out.push(`<li>${trimmed.replace(/^[-*•]\s+/, "")}</li>`);
            } else {
                if (inList) {
                    out.push("</ul>");
                    inList = false;
                }
                if (trimmed) {
                    out.push(`<p>${trimmed}</p>`);
                }
            }
        }
        if (inList) out.push("</ul>");
        return out.join("");
    }

    async function readError(response) {
        try {
            const payload = await response.json();
            const detail = payload.detail;
            if (detail && typeof detail === "object") {
                return detail.suggestion_text
                    ? `${detail.error_message || "Đánh giá chưa nhất quán."} ${detail.suggestion_text}`
                    : JSON.stringify(detail);
            }
            return detail || payload.message || `HTTP ${response.status}`;
        } catch {
            return `HTTP ${response.status}`;
        }
    }

    function showError(error, selector) {
        setText(selector, error instanceof Error ? error.message : String(error));
        const element = $(selector);
        element?.classList.remove("hidden", "text-slate-500", "text-slate-600", "text-emerald-700");
        element?.classList.add("text-red-600");
    }

    function showStatus(message, selector, isError = false) {
        const element = $(selector);
        if (!element) return;
        element.textContent = message;
        element.classList.remove("hidden", "text-red-600", "text-slate-500", "text-slate-600", "text-emerald-700");
        element.classList.add(isError ? "text-red-600" : "text-emerald-700");
    }

    function showWelcomeModal(open = true) {
        const modal = $("#welcome-modal");
        if (!modal) return;
        modal.classList.toggle("hidden", !open);
        modal.classList.toggle("flex", open);
        if (open) initializeWelcomeGoogleButton();
    }

    function showMemberGate(open = true) {
        const modal = $("#member-gate-modal");
        if (!modal) return;
        modal.classList.toggle("hidden", !open);
        modal.classList.toggle("flex", open);
    }

    function initializeWelcomeGoogleButton(attempt = 0) {
        const container = $("#welcome-google-button");
        if (!container || container.dataset.ready === "true") return;
        if (!window.google?.accounts?.id) {
            if (attempt < 20) window.setTimeout(() => initializeWelcomeGoogleButton(attempt + 1), 250);
            return;
        }
        window.google.accounts.id.renderButton(container, {
            type: "standard",
            theme: "filled_blue",
            size: "large",
            text: "continue_with",
            width: Math.min(360, Math.max(240, container.parentElement?.clientWidth || 320)),
            callback: window.handleGoogleLogin,
        });
        container.dataset.ready = "true";
    }

    function renderAuthenticatedUser(user) {
        const authContainer = $("#google-auth-container");
        const profileContainer = $("#user-profile-container");
        const avatar = $("#user-avatar");
        const avatarFallback = $("#user-avatar-fallback");
        if (!authContainer || !profileContainer || !user) return;
        authContainer.classList.add("hidden");
        profileContainer.classList.remove("hidden");
        profileContainer.classList.add("flex");
        setText("#user-name", user.ho_ten || user.ten_dang_nhap || user.email || "Người dùng");

        const displayName = user.ho_ten || user.ten_dang_nhap || user.email || "Người dùng";
        const initials = displayName
            .trim()
            .split(/\s+/)
            .slice(-2)
            .map((part) => part[0] || "")
            .join("")
            .toLocaleUpperCase();
        if (avatarFallback) {
            avatarFallback.textContent = initials || "U";
            avatarFallback.classList.remove("hidden");
            avatarFallback.classList.add("inline-flex");
        }

        const imageUrl = typeof user.anh_dai_dien === "string"
            ? user.anh_dai_dien.trim()
            : "";
        let safeImageUrl = "";
        if (imageUrl) {
            try {
                const parsedUrl = new URL(imageUrl, window.location.origin);
                if (parsedUrl.protocol === "https:" || parsedUrl.origin === window.location.origin) {
                    safeImageUrl = parsedUrl.href;
                }
            } catch {
                safeImageUrl = "";
            }
        }

        if (avatar && safeImageUrl) {
            avatar.onerror = () => {
                avatar.classList.add("hidden");
                avatarFallback?.classList.remove("hidden");
                avatarFallback?.classList.add("inline-flex");
            };
            avatar.onload = () => {
                avatar.classList.remove("hidden");
                avatarFallback?.classList.add("hidden");
                avatarFallback?.classList.remove("inline-flex");
            };
            avatar.src = safeImageUrl;
        } else {
            if (avatar) {
                avatar.removeAttribute("src");
                avatar.classList.add("hidden");
            }
        }
    }

    function clearAuthenticatedUser() {
        localStorage.removeItem("auth_token");
        localStorage.removeItem("auth_user");
        sessionStorage.removeItem("guest_mode");
        $("#user-profile-container")?.classList.add("hidden");
        $("#user-profile-container")?.classList.remove("flex");
        $("#google-auth-container")?.classList.remove("hidden");
        showWelcomeModal(true);
    }

    async function handleGoogleLogin(response) {
        if (!response?.credential) {
            showError(new Error("Google không trả về thông tin xác thực."), "#auth-status");
            return;
        }
        try {
            const result = await fetch("/api/auth/google", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ credential: response.credential }),
            });
            if (!result.ok) throw new Error(await readError(result));
            const payload = await result.json();
            const data = payload.data;
            localStorage.setItem("auth_token", data.access_token);
            localStorage.setItem("auth_user", JSON.stringify(data.user));
            sessionStorage.removeItem("guest_mode");
            renderAuthenticatedUser(data.user);
            showWelcomeModal(false);
            showMemberGate(false);
            window.location.reload();
        } catch (error) {
            showError(error, "#welcome-auth-status");
            showError(error, "#auth-status");
        }
    }
    window.handleGoogleLogin = handleGoogleLogin;

    // =========================================================================
    // 1. NÉN ẢNH CLIENT (1280px, JPEG 0.85) & QUÉT ĐA ẢNH (BATCH SCAN <= 10 ẢNH)
    // =========================================================================

    function compressImageToJpeg(file) {
        return new Promise((resolve, reject) => {
            if (!file || !file.type || !file.type.startsWith("image/")) {
                reject(new Error("Tệp không phải là định dạng hình ảnh hợp lệ."));
                return;
            }
            const objectUrl = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                try {
                    const origW = img.naturalWidth || img.width;
                    const origH = img.naturalHeight || img.height;
                    if (!origW || !origH) {
                        URL.revokeObjectURL(objectUrl);
                        reject(new Error("Không đọc được kích thước ảnh."));
                        return;
                    }
                    const maxSide = Math.max(origW, origH);
                    const scale = maxSide > MAX_CANVAS_EDGE ? MAX_CANVAS_EDGE / maxSide : 1;
                    const targetW = Math.max(1, Math.round(origW * scale));
                    const targetH = Math.max(1, Math.round(origH * scale));
                    const canvas = document.createElement("canvas");
                    canvas.width = targetW;
                    canvas.height = targetH;
                    const ctx = canvas.getContext("2d");
                    ctx.drawImage(img, 0, 0, targetW, targetH);
                    canvas.toBlob(
                        (blob) => {
                            URL.revokeObjectURL(objectUrl);
                            if (!blob) {
                                reject(new Error("Không thể nén ảnh bằng Canvas."));
                                return;
                            }
                            const previewUrl = URL.createObjectURL(blob);
                            resolve({
                                blob,
                                width: targetW,
                                height: targetH,
                                previewUrl,
                                fileName: (file.name || "field_scan.jpg").replace(/\.[^.]+$/, "") + ".jpg",
                            });
                        },
                        "image/jpeg",
                        JPEG_QUALITY
                    );
                } catch (err) {
                    URL.revokeObjectURL(objectUrl);
                    reject(err);
                }
            };
            img.onerror = () => {
                URL.revokeObjectURL(objectUrl);
                reject(new Error(`Không thể đọc tệp ảnh "${file.name || ""}".`));
            };
            img.src = objectUrl;
        });
    }

    async function handleIncomingFiles(fileList) {
        const files = Array.from(fileList || []).filter((f) => f && f.type && f.type.startsWith("image/"));
        if (!files.length) {
            showError(new Error("Vui lòng chọn ít nhất một tệp hình ảnh (JPG, PNG, WEBP)."), "#analyze-status");
            return;
        }
        const remainingSlots = MAX_BATCH_IMAGES - state.batchItems.length;
        if (remainingSlots <= 0) {
            showError(
                new Error(`Mỗi phiên chỉ tối đa ${MAX_BATCH_IMAGES} ảnh. Vui lòng xóa bớt ảnh hoặc chốt phiên hiện tại.`),
                "#analyze-status"
            );
            return;
        }
        let acceptedFiles = files;
        if (files.length > remainingSlots) {
            acceptedFiles = files.slice(0, remainingSlots);
            showStatus(
                `Giới hạn tối đa ${MAX_BATCH_IMAGES} ảnh/phiên: hệ thống chỉ nhận thêm ${remainingSlots} ảnh đầu tiên.`,
                "#analyze-status",
                true
            );
        } else {
            $("#analyze-status")?.classList.add("hidden");
        }

        const newItems = [];
        for (const file of acceptedFiles) {
            const itemId = state.nextBatchId++;
            const item = {
                id: itemId,
                originalName: file.name || `Ảnh #${itemId}`,
                fileName: `scan_${itemId}.jpg`,
                status: "compressing",
                blob: null,
                previewUrl: "",
                annotatedImageSrc: "",
                imageWidth: 0,
                imageHeight: 0,
                detections: [],
                errorMessage: "",
            };
            state.batchItems.push(item);
            newItems.push({ item, file });
        }
        renderBatchQueue();

        await Promise.all(
            newItems.map(async ({ item, file }) => {
                try {
                    const compressed = await compressImageToJpeg(file);
                    item.blob = compressed.blob;
                    item.previewUrl = compressed.previewUrl;
                    item.imageWidth = compressed.width;
                    item.imageHeight = compressed.height;
                    item.fileName = compressed.fileName;
                    await scanSingleBatchItem(item);
                } catch (err) {
                    item.status = "error";
                    item.errorMessage = err instanceof Error ? err.message : "Lỗi xử lý ảnh.";
                    renderBatchQueue();
                }
            })
        );
    }

    async function scanSingleBatchItem(item) {
        if (!item || !item.blob) return;
        item.status = "scanning";
        item.errorMessage = "";
        renderBatchQueue();

        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 30000);
        try {
            const formData = new FormData();
            formData.append("image", item.blob, item.fileName);
            const response = await fetch("/api/analyze/single", {
                method: "POST",
                body: formData,
                signal: controller.signal,
            });
            if (!response.ok) {
                throw new Error(await readError(response));
            }
            const payload = await response.json();
            item.detections = Array.isArray(payload.detections) ? payload.detections : [];
            item.imageWidth = Number(payload.image_width || item.imageWidth);
            item.imageHeight = Number(payload.image_height || item.imageHeight);
            item.annotatedImageSrc = payload.annotated_image_base64
                ? `data:image/jpeg;base64,${payload.annotated_image_base64}`
                : item.previewUrl;
            item.status = "done";

            for (const det of item.detections) {
                const speciesInfo = SPECIES_BY_CLASS_ID[Number(det.class_id)] || SPECIES_BY_YOLO[det.ma_lop_yolo];
                if (speciesInfo && !state.seenSpeciesIds.has(speciesInfo.ma_sau_hai)) {
                    state.seenSpeciesIds.add(speciesInfo.ma_sau_hai);
                    state.selectedSpeciesIds.add(speciesInfo.ma_sau_hai);
                }
            }
        } catch (err) {
            item.status = "error";
            item.errorMessage =
                err?.name === "AbortError"
                    ? "Hết thời gian chờ (mạng yếu). Nhấn Thử lại để quét lại ảnh này."
                    : err instanceof Error
                      ? err.message
                      : "Lỗi kết nối mạng khi quét ảnh.";
        } finally {
            window.clearTimeout(timeoutId);
            renderBatchQueue();
        }
    }

    window.retryBatchItem = function (itemId) {
        const item = state.batchItems.find((entry) => entry.id === Number(itemId));
        if (item && item.blob) {
            scanSingleBatchItem(item);
        }
    };

    window.removeBatchItem = function (itemId) {
        const idx = state.batchItems.findIndex((entry) => entry.id === Number(itemId));
        if (idx >= 0) {
            const [removed] = state.batchItems.splice(idx, 1);
            if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
            renderBatchQueue();
        }
    };

    function clearAllBatchItems() {
        for (const item of state.batchItems) {
            if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
        }
        state.batchItems = [];
        state.selectedSpeciesIds.clear();
        state.seenSpeciesIds.clear();
        renderBatchQueue();
    }

    window.toggleBatchSpecies = function (maSauHai, checked) {
        const id = Number(maSauHai);
        if (checked) {
            state.selectedSpeciesIds.add(id);
        } else {
            state.selectedSpeciesIds.delete(id);
        }
        renderBatchSummary();
    };

    function aggregateDetectedSpecies() {
        const map = new Map();
        for (const item of state.batchItems) {
            if (item.status !== "done") continue;
            for (const det of item.detections || []) {
                const classId = Number(det.class_id);
                const info = SPECIES_BY_CLASS_ID[classId] || SPECIES_BY_YOLO[det.ma_lop_yolo];
                if (!info) continue;
                const entry = map.get(info.ma_sau_hai) || {
                    ma_sau_hai: info.ma_sau_hai,
                    class_id: classId,
                    ma_lop_yolo: info.ma_lop_yolo,
                    ten_tieng_viet: det.ten_tieng_viet || info.ten_tieng_viet,
                    count: 0,
                    maxConfidence: 0,
                };
                entry.count += 1;
                entry.maxConfidence = Math.max(entry.maxConfidence, Number(det.confidence || 0));
                map.set(info.ma_sau_hai, entry);
            }
        }
        return Array.from(map.values()).sort((a, b) => b.count - a.count || a.ma_sau_hai - b.ma_sau_hai);
    }

    function renderBatchQueue() {
        const section = $("#batch-queue-section");
        const grid = $("#batch-queue-grid");
        const badge = $("#batch-count-badge");
        if (!section || !grid) return;

        if (!state.batchItems.length) {
            section.classList.add("hidden");
            $("#batch-summary-panel")?.classList.add("hidden");
            return;
        }
        section.classList.remove("hidden");
        if (badge) badge.textContent = `${state.batchItems.length} / ${MAX_BATCH_IMAGES} ảnh`;

        grid.innerHTML = state.batchItems
            .map((item, index) => {
                const imgSrc = item.annotatedImageSrc || item.previewUrl;
                let statusBadge = "";
                let detectionsHtml = "";
                let retryButton = "";

                if (item.status === "compressing" || item.status === "scanning") {
                    statusBadge = `<span class="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">⏳ Đang quét AI...</span>`;
                    detectionsHtml = `<p class="text-xs text-slate-500">Đang chuẩn hóa &amp; nhận diện bằng YOLO11s...</p>`;
                } else if (item.status === "error") {
                    statusBadge = `<span class="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-700">⚠️ Lỗi kết nối</span>`;
                    detectionsHtml = `<p class="text-xs font-medium text-red-600">${escapeHtml(item.errorMessage)}</p>`;
                    retryButton = `<button type="button" onclick="window.retryBatchItem(${item.id})" class="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-amber-700">🔄 Thử lại</button>`;
                } else {
                    const count = (item.detections || []).length;
                    statusBadge = count
                        ? `<span class="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">✓ ${count} cá thể</span>`
                        : `<span class="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">Không phát hiện sâu hại</span>`;
                    if (count) {
                        const grouped = {};
                        for (const det of item.detections) {
                            const key = det.ten_tieng_viet || pestDisplayNames[det.ma_lop_yolo] || det.ma_lop_yolo;
                            if (!grouped[key]) grouped[key] = { count: 0, maxConf: 0 };
                            grouped[key].count += 1;
                            grouped[key].maxConf = Math.max(grouped[key].maxConf, Number(det.confidence || 0));
                        }
                        detectionsHtml = `<div class="flex flex-wrap gap-1.5">${Object.entries(grouped)
                            .map(
                                ([name, info]) =>
                                    `<span class="rounded-lg bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-900 ring-1 ring-emerald-200">${escapeHtml(name)} ×${info.count} (${(info.maxConf * 100).toFixed(1)}%)</span>`
                            )
                            .join("")}</div>`;
                    } else {
                        detectionsHtml = `<p class="text-xs text-slate-500">Ảnh này không có khung nhận diện vượt ngưỡng 0.40.</p>`;
                    }
                    detectionsHtml += `<p class="mt-2 rounded-lg bg-amber-50/80 px-2.5 py-1.5 text-[11px] italic leading-4 text-amber-900/90 ring-1 ring-amber-200/70">⚠️ Kết quả nhận diện được tạo bởi mô hình AI (YOLOv11) nên có thể phát sinh sai sót. Vui lòng chỉ sử dụng mang tính tham khảo và đối chiếu thực tế đồng ruộng.</p>`;
                }

                const previewBox = imgSrc
                    ? `<img src="${escapeHtml(imgSrc)}" alt="Ảnh quét #${index + 1}" class="h-full w-full object-contain">`
                    : `<div class="grid h-full place-items-center text-xs text-slate-400">Đang nén ảnh...</div>`;
                const dimText = item.imageWidth ? `${item.imageWidth}×${item.imageHeight}px` : "";

                return `<article class="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                    <div class="relative aspect-video bg-slate-100">
                        ${previewBox}
                        <span class="absolute left-2.5 top-2.5 rounded-lg bg-slate-900/75 px-2 py-0.5 text-xs font-bold text-white">#${index + 1}</span>
                    </div>
                    <div class="flex flex-1 flex-col justify-between gap-3 p-3.5">
                        <div class="space-y-2">
                            <div class="flex items-center justify-between gap-2">
                                <span class="truncate text-xs font-semibold text-slate-700" title="${escapeHtml(item.originalName)}">${escapeHtml(item.originalName)}</span>
                                ${statusBadge}
                            </div>
                            ${detectionsHtml}
                        </div>
                        <div class="flex items-center justify-between border-t border-slate-100 pt-2.5">
                            <span class="text-[11px] text-slate-400">${dimText}</span>
                            <div class="flex items-center gap-2">
                                ${retryButton}
                                <button type="button" onclick="window.removeBatchItem(${item.id})" class="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-50">Xóa ảnh</button>
                            </div>
                        </div>
                    </div>
                </article>`;
            })
            .join("");

        renderBatchSummary();
    }

    function renderBatchSummary() {
        const panel = $("#batch-summary-panel");
        const checklist = $("#batch-species-checklist");
        const warning = $("#finalize-warning");
        const guestHint = $("#guest-finalize-hint");
        const finalizeBtn = $("#finalize-session-button");
        if (!panel || !checklist || !finalizeBtn) return;

        if (!state.batchItems.length) {
            panel.classList.add("hidden");
            return;
        }
        panel.classList.remove("hidden");

        const isGuest = !localStorage.getItem("auth_token");
        guestHint?.classList.toggle("hidden", !isGuest);

        const detectedSpecies = aggregateDetectedSpecies();
        const hasPendingOrError = state.batchItems.some((item) => item.status !== "done");
        const selectedSpecies = detectedSpecies.filter((sp) => state.selectedSpeciesIds.has(sp.ma_sau_hai));

        if (!detectedSpecies.length) {
            const msg = hasPendingOrError
                ? "Đang chờ quét xong các ảnh trong hàng đợi..."
                : "Chưa phát hiện loài sâu hại nào trong các ảnh đã tải lên.";
            checklist.innerHTML = `<div class="col-span-2 rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center text-xs text-slate-500">${msg}</div>`;
        } else {
            checklist.innerHTML = detectedSpecies
                .map((sp) => {
                    const checked = state.selectedSpeciesIds.has(sp.ma_sau_hai);
                    const checkedAttr = checked ? "checked" : "";
                    return `<label class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm transition has-[:checked]:border-emerald-600 has-[:checked]:bg-emerald-50/70">
                        <div class="flex items-center gap-3">
                            <input type="checkbox" class="h-4 w-4 accent-emerald-600" ${checkedAttr} onchange="window.toggleBatchSpecies(${sp.ma_sau_hai}, this.checked)">
                            <div>
                                <p class="text-sm font-bold text-slate-900">${escapeHtml(sp.ten_tieng_viet)}</p>
                                <p class="text-xs text-slate-500">Mã lớp: <span class="font-mono">${escapeHtml(sp.ma_lop_yolo)}</span> · Độ tin cậy: ${(sp.maxConfidence * 100).toFixed(1)}%</p>
                            </div>
                        </div>
                        <span class="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">${sp.count} cá thể</span>
                    </label>`;
                })
                .join("");
        }

        const isEmptySelection = selectedSpecies.length === 0;
        warning?.classList.toggle("hidden", !isEmptySelection);
        finalizeBtn.disabled = isEmptySelection || hasPendingOrError;
    }

    async function finalizeBatchSession() {
        const finalizeBtn = $("#finalize-session-button");
        const doneItems = state.batchItems.filter((item) => item.status === "done" && item.blob);
        const detectedSpecies = aggregateDetectedSpecies();
        const selectedSpecies = detectedSpecies.filter((sp) => state.selectedSpeciesIds.has(sp.ma_sau_hai));

        if (!doneItems.length || !selectedSpecies.length) {
            $("#finalize-warning")?.classList.remove("hidden");
            if (finalizeBtn) finalizeBtn.disabled = true;
            return;
        }

        const detectionsPayload = [];
        doneItems.forEach((item, imageIndex) => {
            for (const det of item.detections || []) {
                detectionsPayload.push({
                    class_id: Number(det.class_id),
                    bbox: (det.bbox || []).map((val) => Number(val)),
                    confidence: Number(det.confidence),
                    image_index: imageIndex,
                });
            }
        });

        const metadata = {
            detections: detectionsPayload,
            image_sizes: doneItems.map((item) => ({
                image_width: Number(item.imageWidth),
                image_height: Number(item.imageHeight),
            })),
            danh_sach_ma_sau_hai: selectedSpecies.map((sp) => Number(sp.ma_sau_hai)),
            nhiet_do: Number($("#knn-temperature")?.value || 28),
            do_am: Number($("#knn-humidity")?.value || 80),
            quy_mo_dien_tich: "1 ha",
        };

        const formData = new FormData();
        formData.append("metadata", JSON.stringify(metadata));
        const isAuthenticated = Boolean(localStorage.getItem("auth_token"));
        if (isAuthenticated) {
            doneItems.forEach((item, idx) => {
                formData.append("images", item.blob, `scan_${idx + 1}.jpg`);
            });
        }

        if (finalizeBtn) finalizeBtn.disabled = true;
        showStatus("Đang chốt phiên phân tích...", "#analyze-status", false);

        try {
            const response = await fetch("/api/sessions/finalize", {
                method: "POST",
                headers: authHeaders(),
                body: formData,
            });
            if (response.status === 401) {
                clearAuthenticatedUser();
                throw new Error("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại hoặc tiếp tục ở chế độ Khách.");
            }
            if (!response.ok) {
                throw new Error(await readError(response));
            }
            const payload = await response.json();
            const data = payload.data || {};
            const galleryUrls =
                Array.isArray(data.images) && data.images.length
                    ? data.images.map((img) => img.result_url || img.original_url)
                    : doneItems.map((item) => item.annotatedImageSrc || item.previewUrl);

            const maxConf = selectedSpecies.reduce((max, sp) => Math.max(max, sp.maxConfidence), 0);

            activateFinalizedSession({
                ma_phien: data.ma_phien ?? null,
                danh_sach_loai: data.danh_sach_loai || selectedSpecies,
                danh_sach_ma_sau_hai: (data.danh_sach_loai || selectedSpecies).map((item) => Number(item.ma_sau_hai)),
                so_luong_theo_loai: data.so_luong_theo_loai || Object.fromEntries(selectedSpecies.map((sp) => [sp.ma_sau_hai, sp.count])),
                tong_so_luong_phat_hien: data.tong_so_luong_phat_hien ?? selectedSpecies.reduce((s, sp) => s + sp.count, 0),
                maxConfidence: maxConf,
                galleryImages: galleryUrls,
                isGuest: !isAuthenticated,
            });
        } catch (error) {
            showError(error, "#analyze-status");
        } finally {
            if (finalizeBtn) finalizeBtn.disabled = false;
        }
    }

    async function ensureDictionaryCatalog() {
        if (state.dictionaryCatalog.length) return state.dictionaryCatalog;
        try {
            const response = await fetch("/api/dictionary");
            if (response.ok) {
                const payload = await response.json();
                state.dictionaryCatalog = payload.data || [];
            }
        } catch {
            // Ignore dictionary prefetch errors
        }
        return state.dictionaryCatalog;
    }

    function syncSidebarResponsiveState() {
        const detailsEl = $("#sidebar-mobile-details");
        if (!detailsEl) return;
        const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
        detailsEl.open = isDesktop;
    }

    async function renderSidebarSpeciesInfo(speciesList) {
        const hasAllDirectSolutions =
            Array.isArray(speciesList) &&
            speciesList.length > 0 &&
            speciesList.every((sp) => Array.isArray(sp.giai_phap_goc) && sp.giai_phap_goc.length > 0 && sp.dac_diem_hinh_thai);
        const dictCatalog = hasAllDirectSolutions ? state.dictionaryCatalog : await ensureDictionaryCatalog();
        const byYolo = Object.fromEntries(dictCatalog.map((item) => [item.ma_lop_yolo, item]));
        const byId = Object.fromEntries(dictCatalog.map((item) => [Number(item.ma_sau_hai), item]));

        const enriched = (speciesList || []).map((sp) => {
            const cat = byId[Number(sp.ma_sau_hai)] || byYolo[sp.ma_lop_yolo] || {};
            const fallback = SPECIES_BY_PEST_ID[Number(sp.ma_sau_hai)] || SPECIES_BY_YOLO[sp.ma_lop_yolo] || {};
            const rawSolutions =
                Array.isArray(sp.giai_phap_goc) && sp.giai_phap_goc.length
                    ? sp.giai_phap_goc
                    : cat.giai_phap_ipm || [];
            return {
                ma_sau_hai: sp.ma_sau_hai || cat.ma_sau_hai || fallback.ma_sau_hai,
                ma_lop_yolo: sp.ma_lop_yolo || cat.ma_lop_yolo || fallback.ma_lop_yolo,
                ten_tieng_viet: sp.ten_tieng_viet || sp.ten_sau_hai || cat.ten_tieng_viet || fallback.ten_tieng_viet,
                ten_khoa_hoc: sp.ten_khoa_hoc || cat.ten_khoa_hoc || fallback.ten_khoa_hoc || "",
                dac_diem_hinh_thai: sp.dac_diem_hinh_thai || cat.dac_diem_hinh_thai || pestSummaries[sp.ma_lop_yolo]?.info || "",
                cach_thuc_gay_hai: sp.cach_thuc_gay_hai || cat.cach_thuc_gay_hai || pestSummaries[sp.ma_lop_yolo]?.action || "",
                giai_phap_goc: rawSolutions,
                so_luong: sp.so_luong || sp.count || 1,
            };
        });

        $("#quick-guide")?.classList.add("hidden");
        const sidebarDetails = $("#sidebar-mobile-details");
        sidebarDetails?.classList.remove("hidden");
        syncSidebarResponsiveState();
        setText(
            "#sidebar-mobile-species-summary",
            `Đang chọn ${enriched.length} loài: ${enriched.map((item) => `${item.ten_tieng_viet} (${item.so_luong})`).join(", ")}`
        );

        $("#basic-solutions-card")?.classList.remove("hidden");
        setText(
            "#basic-pest-scientific",
            enriched.map((item) => `${item.ten_tieng_viet} (${item.ten_khoa_hoc || item.ma_lop_yolo})`).join(" · ")
        );

        const detailContainer = $("#basic-pest-details");
        if (detailContainer) {
            const isMultiSpecies = enriched.length >= 2;
            detailContainer.innerHTML = enriched
                .map((pest, pestIndex) => {
                    const tier1List = (pest.giai_phap_goc || [])
                        .map((sol, idx) => {
                            const hasPrice = sol.chi_phi_moi_hecta != null;
                            const effSpan =
                                sol.diem_hieu_qua != null
                                    ? `<span>Hiệu quả: <strong>${escapeHtml(sol.diem_hieu_qua)}/10</strong></span>`
                                    : "";
                            const safeSpan =
                                sol.diem_an_toan != null
                                    ? `<span>An toàn: <strong>${escapeHtml(sol.diem_an_toan)}/10</strong></span>`
                                    : "";
                            const metaBadges = hasPrice
                                ? `<div class="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                                    <span class="rounded bg-emerald-100/80 px-1.5 py-0.5 font-semibold text-emerald-900">${formatCurrency(sol.chi_phi_moi_hecta)} đ/ha</span>
                                    <span class="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">${escapeHtml(sol.so_ngay_tac_dung)} ngày</span>
                                    ${effSpan}
                                    ${safeSpan}
                                </div>`
                                : "";
                            const topEffBadge =
                                idx === 0 && hasPrice
                                    ? `<span class="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">Hiệu quả cao nhất</span>`
                                    : "";
                            return `<li class="rounded-lg border border-slate-200/80 bg-slate-50/80 p-2.5">
                                <div class="flex items-start justify-between gap-2">
                                    <span class="text-xs font-bold text-slate-800">${idx + 1}. ${escapeHtml(sol.ten_giai_phap)}</span>
                                    ${topEffBadge}
                                </div>
                                ${metaBadges}
                            </li>`;
                        })
                        .join("");

                    const listBody = tier1List || '<li class="text-xs text-slate-500">Đang cập nhật giải pháp.</li>';
                    const numSolutions = (pest.giai_phap_goc || []).length;

                    if (isMultiSpecies && pestIndex >= 1) {
                        return `<details class="group rounded-xl border border-emerald-200 bg-white p-3.5 shadow-sm">
                            <summary class="flex cursor-pointer list-none items-center justify-between gap-2">
                                <div class="min-w-0">
                                    <span class="font-bold text-slate-900">🐛 ${escapeHtml(pest.ten_tieng_viet)}</span>
                                    <span class="ml-1 text-xs text-slate-500">(${numSolutions} biện pháp gốc)</span>
                                </div>
                                <div class="flex shrink-0 items-center gap-2">
                                    <span class="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">${escapeHtml(pest.so_luong)} cá thể</span>
                                    <span class="text-xs font-bold text-primary transition group-open:rotate-180">▼</span>
                                </div>
                            </summary>
                            <div class="mt-3 space-y-2.5 border-t border-slate-100 pt-2.5">
                                <p class="text-xs italic text-slate-500">${escapeHtml(pest.ten_khoa_hoc)}</p>
                                <div class="text-xs leading-5 text-slate-700">
                                    <p><strong class="text-emerald-800">Hình thái:</strong> ${escapeHtml(pest.dac_diem_hinh_thai || "Đang cập nhật.")}</p>
                                    <p class="mt-1"><strong class="text-emerald-800">Gây hại:</strong> ${escapeHtml(pest.cach_thuc_gay_hai || "Đang cập nhật.")}</p>
                                </div>
                                <div class="border-t border-emerald-100 pt-2.5">
                                    <p class="text-xs font-bold text-emerald-900">🛡️ Giải pháp gốc trị ${escapeHtml(pest.ten_tieng_viet)} (${numSolutions} biện pháp):</p>
                                    <ul class="mt-2 space-y-1.5">${listBody}</ul>
                                </div>
                            </div>
                        </details>`;
                    }

                    return `<div class="space-y-2.5 rounded-xl border border-emerald-200 bg-white p-3.5 shadow-sm">
                        <div class="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                            <div>
                                <h4 class="font-bold text-slate-900">🐛 ${escapeHtml(pest.ten_tieng_viet)}</h4>
                                <p class="text-xs italic text-slate-500">${escapeHtml(pest.ten_khoa_hoc)}</p>
                            </div>
                            <span class="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">${escapeHtml(pest.so_luong)} cá thể</span>
                        </div>
                        <div class="text-xs leading-5 text-slate-700">
                            <p><strong class="text-emerald-800">Hình thái:</strong> ${escapeHtml(pest.dac_diem_hinh_thai || "Đang cập nhật.")}</p>
                            <p class="mt-1"><strong class="text-emerald-800">Gây hại:</strong> ${escapeHtml(pest.cach_thuc_gay_hai || "Đang cập nhật.")}</p>
                        </div>
                        <div class="border-t border-emerald-100 pt-2.5">
                            <p class="text-xs font-bold text-emerald-900">🛡️ Giải pháp gốc trị ${escapeHtml(pest.ten_tieng_viet)} (${numSolutions} biện pháp):</p>
                            <ul class="mt-2 space-y-1.5">${listBody}</ul>
                        </div>
                    </div>`;
                })
                .join("");
        }

        const allSolutions = new Map();
        let totalLinksCount = 0;
        for (const pest of enriched) {
            for (const sol of pest.giai_phap_goc || []) {
                totalLinksCount += 1;
                allSolutions.set(sol.ma_giai_phap || sol.ten_giai_phap, sol.ten_giai_phap);
            }
        }
        const solutionsContainer = $("#basic-solutions-list");
        if (solutionsContainer) {
            solutionsContainer.innerHTML = allSolutions.size
                ? `<p class="w-full text-xs text-slate-600">Tổng cộng <strong>${totalLinksCount} lượt giải pháp đơn loài</strong> (${allSolutions.size} chế phẩm duy nhất) sẽ được đưa vào <strong>Phễu lọc 4 bước DSS</strong> để gom gói tối giản &amp; kiểm tra xung đột.</p>`
                : '<span class="text-xs text-slate-500">Nhấn Phân tích AHP bên dưới để xếp hạng giải pháp tối ưu.</span>';
        }
    }

    function activateFinalizedSession(sessionData, options = { scrollToDss: true }) {
        state.finalizedSession = sessionData;
        state.analysis = {
            ma_phien: sessionData.ma_phien,
            ai: {
                danh_sach_loai: sessionData.danh_sach_loai,
                so_luong_theo_loai: sessionData.so_luong_theo_loai,
            },
        };

        const names = (sessionData.danh_sach_loai || []).map(
            (item) => item.ten_tieng_viet || item.ten_sau_hai || pestDisplayNames[item.ma_lop_yolo] || item.ma_lop_yolo
        );
        setText("#pest-name", names.join(", ") || "Không phát hiện");

        const badgesContainer = $("#finalized-species-badges");
        if (badgesContainer) {
            badgesContainer.innerHTML = (sessionData.danh_sach_loai || [])
                .map((item) => {
                    const label = item.ten_tieng_viet || item.ten_sau_hai || pestDisplayNames[item.ma_lop_yolo] || item.ma_lop_yolo;
                    const qty = item.so_luong ?? sessionData.so_luong_theo_loai?.[item.ma_sau_hai] ?? 1;
                    return `<span class="rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-bold text-white">${escapeHtml(label)}: ${escapeHtml(qty)} cá thể</span>`;
                })
                .join("");
        }

        const totalCount = sessionData.tong_so_luong_phat_hien || 0;
        const confText =
            sessionData.maxConfidence && sessionData.maxConfidence > 0
                ? `${totalCount} cá thể · Độ tin cậy đỉnh ${(Number(sessionData.maxConfidence) * 100).toFixed(1)}%`
                : `${totalCount} cá thể đã xác nhận`;
        setText("#confidence", confText);

        $("#guest-save-banner")?.classList.toggle("hidden", !sessionData.isGuest);

        const gallery = $("#finalized-gallery");
        const resultImg = $("#result-image");
        const images = (sessionData.galleryImages || []).filter(Boolean);
        if (resultImg && images.length) {
            resultImg.src = historyImageUrl(images[0]);
            resultImg.classList.remove("hidden");
        }
        if (gallery) {
            if (images.length > 1) {
                gallery.classList.remove("hidden");
                gallery.classList.add("flex");
                gallery.innerHTML = images
                    .map((url, idx) => {
                        const resolved = historyImageUrl(url);
                        return `<button type="button" onclick="document.querySelector('#result-image').src='${escapeHtml(resolved)}'" class="overflow-hidden rounded-lg border-2 border-emerald-500/40 transition hover:border-primary">
                            <img src="${escapeHtml(resolved)}" alt="Ảnh phiên #${idx + 1}" class="h-14 w-20 object-cover">
                        </button>`;
                    })
                    .join("");
            } else {
                gallery.classList.add("hidden");
                gallery.classList.remove("flex");
                gallery.innerHTML = "";
            }
        }

        renderSidebarSpeciesInfo(sessionData.danh_sach_loai || []);

        $("#upload-panel")?.classList.add("hidden");
        $("#result-panel")?.classList.remove("hidden");
        $("#pairwise-ahp-panel")?.classList.remove("hidden");

        if (options.scrollToDss) {
            window.setTimeout(() => {
                $("#pairwise-ahp-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
            }, 120);
        }
    }

    // =========================================================================
    // 2. HỆ HỖ TRỢ RA QUYẾT ĐỊNH ĐA LOÀI (AHP + SET COVER + CSP + GOWER KNN)
    // =========================================================================

    function bipolarToSaaty(value) {
        const numericValue = Number(value);
        if (numericValue === 0) return 1;
        if (numericValue < 0) return Math.abs(numericValue) + 1;
        return 1 / (numericValue + 1);
    }

    function buildAhpMatrixFromComparisons(comparisons) {
        const matrix = [
            [1, 1, 1, 1],
            [1, 1, 1, 1],
            [1, 1, 1, 1],
            [1, 1, 1, 1],
        ];
        const pairs = [
            [0, 1],
            [0, 2],
            [0, 3],
            [1, 2],
            [1, 3],
            [2, 3],
        ];
        pairs.forEach(([r, c], idx) => {
            const val = Number(comparisons[idx] || 1);
            matrix[r][c] = val;
            matrix[c][r] = Number((1 / val).toFixed(6));
        });
        return matrix;
    }

    function evaluateAhpConsistency(matrix) {
        const geo = matrix.map((row) => Math.pow(row.reduce((p, v) => p * v, 1), 0.25));
        const total = geo.reduce((s, v) => s + v, 0);
        const weights = geo.map((v) => v / total);
        let lambdaMax = 0;
        for (let r = 0; r < 4; r += 1) {
            let rowSum = 0;
            for (let c = 0; c < 4; c += 1) rowSum += matrix[r][c] * weights[c];
            lambdaMax += rowSum / weights[r];
        }
        lambdaMax /= 4;
        const ci = (lambdaMax - 4) / 3;
        const cr = Math.max(0, ci / 0.9);

        const pairs = [
            [0, 1],
            [0, 2],
            [0, 3],
            [1, 2],
            [1, 3],
            [2, 3],
        ];
        let worstSliderIndex = 0;
        let maxDeviation = -1;
        pairs.forEach(([r, c], idx) => {
            const idealRatio = weights[r] / weights[c];
            const actual = matrix[r][c];
            const ratioDev = Math.max(actual / idealRatio, idealRatio / actual);
            if (ratioDev > maxDeviation) {
                maxDeviation = ratioDev;
                worstSliderIndex = idx;
            }
        });
        return { weights, ci, cr, lambdaMax, worstSliderIndex };
    }

    function selectedValue(name, fallback) {
        return document.querySelector(`input[name="${name}"]:checked`)?.value || fallback;
    }

    function getKNNContext() {
        return {
            nhiet_do: Number($("#knn-temperature")?.value || 32),
            do_am: Number($("#knn-humidity")?.value || 80),
            mua_vu: $("#knn-season")?.value || "dong_xuan",
            giai_doan_lua: selectedValue("knn-stage", "de_nhanh"),
            mat_do: Number(selectedValue("knn-density", "1")),
        };
    }

    async function initializeWeather() {
        const month = new Date().getMonth() + 1;
        const defaultSeason = month >= 11 || month <= 3 ? "dong_xuan" : month <= 8 ? "he_thu" : "thu_dong";
        const seasonLabels = { dong_xuan: "Đông Xuân", he_thu: "Hè Thu", thu_dong: "Thu Đông" };
        const fallback = { name: null, temperature: 32, humidity: 80, season: defaultSeason };
        let weather = fallback;

        try {
            const position = await new Promise((resolve, reject) => {
                if (!navigator.geolocation) {
                    reject(new Error("Trình duyệt không hỗ trợ định vị."));
                    return;
                }
                navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 6000 });
            });
            const { latitude, longitude } = position.coords;
            const response = await fetch(
                `https://api.openweathermap.org/data/2.5/weather?lat=${latitude}&lon=${longitude}&units=metric&lang=vi&appid=85ff7f29b31625f72866c6ec5905e33b`
            );
            if (!response.ok) throw new Error("Không lấy được thời tiết.");
            const payload = await response.json();
            weather = {
                name: payload.name && payload.name !== "Không xác định" ? payload.name : null,
                temperature: Number(payload.main?.temp ?? fallback.temperature),
                humidity: Number(payload.main?.humidity ?? fallback.humidity),
                season: fallback.season,
            };
        } catch {
            weather = fallback;
        }

        const tempInput = $("#knn-temperature");
        const humInput = $("#knn-humidity");
        const seasonInput = $("#knn-season");
        if (tempInput) tempInput.value = weather.temperature.toFixed(1);
        if (humInput) humInput.value = String(weather.humidity);
        if (seasonInput) seasonInput.value = weather.season;

        if (weather.name) {
            setText(
                "#weather-summary",
                `Vị trí hiện tại: ${weather.name} — Thời tiết: ${weather.temperature.toFixed(1)}°C, độ ẩm ${weather.humidity}%, vụ ${seasonLabels[weather.season]}.`
            );
        } else {
            setText(
                "#weather-summary",
                `Chưa xác định vị trí (nhấn Chỉnh sửa để chọn) — Mặc định: ${weather.temperature.toFixed(1)}°C, độ ẩm ${weather.humidity}%, vụ ${seasonLabels[weather.season]}.`
            );
        }
    }

    function updateAHPValue(index) {
        const slider = $(`#ahp-slider-${index}`);
        const output = $(`#ahp-value-${index}`);
        if (!slider || !output) return;
        const value = Number(slider.value);
        output.textContent =
            value === 0
                ? "Ngang nhau (1)"
                : `${value < 0 ? "Ưu tiên trái" : "Ưu tiên phải"} (mức ${Math.abs(value) + 1})`;
    }

    function clearAHPConflict() {
        for (let index = 0; index < 6; index += 1) {
            $(`#ahp-pair-${index}`)?.classList.remove("border-red-500", "bg-red-50", "ring-2", "ring-red-100");
        }
        const error = $("#pairwise-ahp-error");
        if (error) {
            error.classList.add("hidden");
            error.textContent = "";
        }
    }

    function highlightAhpSliderError(sliderIndex, message) {
        clearAHPConflict();
        if (sliderIndex >= 0 && sliderIndex < 6) {
            $(`#ahp-pair-${sliderIndex}`)?.classList.add("border-red-500", "bg-red-50", "ring-2", "ring-red-100");
        }
        const error = $("#pairwise-ahp-error");
        if (error) {
            error.textContent = message;
            error.classList.remove("hidden");
        }
    }

    function renderPlanUsageAndCombinationDetailsHtml(plan) {
        const solutions = Array.isArray(plan?.giai_phap) ? plan.giai_phap : [];
        const hasSolutionGuide = solutions.some(
            (sol) => sol?.mo_ta || sol?.cach_su_dung || sol?.luu_y_khi_dung || sol?.co_so_khoa_hoc
        );
        const guidance = plan?.goi_y_ket_hop_va_tranh;
        const hasCombinationGuide =
            guidance &&
            ((Array.isArray(guidance.co_the_ket_hop_ho_tro) && guidance.co_the_ket_hop_ho_tro.length > 0) ||
                (Array.isArray(guidance.can_gian_ngay_neu_dung_kem) && guidance.can_gian_ngay_neu_dung_kem.length > 0) ||
                (Array.isArray(guidance.tuyet_doi_tranh_pha_chung) && guidance.tuyet_doi_tranh_pha_chung.length > 0));

        if (!hasSolutionGuide && !hasCombinationGuide) {
            return "";
        }

        let solutionsGuideHtml = "";
        if (hasSolutionGuide) {
            const itemsHtml = solutions
                .map((sol) => {
                    const rows = [];
                    if (sol?.mo_ta) {
                        rows.push(`<p><strong class="text-slate-800">• Cơ chế / Mô tả:</strong> ${escapeHtml(sol.mo_ta)}</p>`);
                    }
                    if (sol?.cach_su_dung) {
                        rows.push(`<p><strong class="text-emerald-800">• Cách sử dụng:</strong> ${escapeHtml(sol.cach_su_dung)}</p>`);
                    }
                    if (sol?.luu_y_khi_dung) {
                        rows.push(`<p><strong class="text-amber-800">• Lưu ý thực địa:</strong> ${escapeHtml(sol.luu_y_khi_dung)}</p>`);
                    }
                    if (sol?.co_so_khoa_hoc) {
                        rows.push(`<p><strong class="text-slate-600">• Cơ sở khoa học:</strong> <em>${escapeHtml(sol.co_so_khoa_hoc)}</em></p>`);
                    }
                    if (!rows.length) return "";
                    return `<div class="rounded-lg border border-slate-200 bg-white p-2.5">
                        <p class="font-bold text-slate-900">🛡️ ${escapeHtml(sol.ten_giai_phap)}</p>
                        <div class="mt-1.5 space-y-1 text-xs leading-5 text-slate-700">${rows.join("")}</div>
                    </div>`;
                })
                .filter(Boolean)
                .join("");

            if (itemsHtml) {
                solutionsGuideHtml = `<div class="space-y-2">
                    <p class="text-xs font-bold uppercase tracking-wide text-emerald-900">1. Cách dùng &amp; Lưu ý ngoài ruộng</p>
                    <div class="space-y-2">${itemsHtml}</div>
                </div>`;
            }
        }

        let combinationGuideHtml = "";
        if (hasCombinationGuide) {
            const supportList = Array.isArray(guidance?.co_the_ket_hop_ho_tro) ? guidance.co_the_ket_hop_ho_tro : [];
            const isolationList = Array.isArray(guidance?.can_gian_ngay_neu_dung_kem) ? guidance.can_gian_ngay_neu_dung_kem : [];
            const forbiddenList = Array.isArray(guidance?.tuyet_doi_tranh_pha_chung) ? guidance.tuyet_doi_tranh_pha_chung : [];

            const blocks = [];
            if (supportList.length) {
                const badges = supportList
                    .map(
                        (name) =>
                            `<span class="inline-block rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-900">✓ ${escapeHtml(name)}</span>`
                    )
                    .join(" ");
                blocks.push(`<div class="rounded-lg border border-emerald-200 bg-white p-2.5">
                    <p class="font-bold text-emerald-900">🌱 Có thể kết hợp hỗ trợ (không xung đột):</p>
                    <div class="mt-1.5 flex flex-wrap gap-1.5">${badges}</div>
                </div>`);
            }
            if (isolationList.length) {
                const isoItems = isolationList
                    .map((item) => {
                        const inName = item?.ten_trong_goi || item?.ten_giai_phap_1 || "";
                        const outName = item?.ten_ngoai_goi || item?.ten_giai_phap_2 || "";
                        const days = item?.so_ngay_cach_ly ?? "-";
                        const reason = item?.ly_do || item?.ly_do_khoa_hoc || "";
                        return `<li class="rounded bg-amber-50/70 p-2">
                            <p class="font-semibold text-amber-950">⏳ Nếu dùng thêm <strong>${escapeHtml(outName)}</strong> cùng với <strong>${escapeHtml(inName)}</strong>: cần giãn cách <strong>${escapeHtml(days)} ngày</strong>.</p>
                            <p class="mt-0.5 text-slate-600">${escapeHtml(reason)}</p>
                        </li>`;
                    })
                    .join("");
                blocks.push(`<div class="rounded-lg border border-amber-200 bg-white p-2.5">
                    <p class="font-bold text-amber-900">⚠️ Cần cách ly nếu dùng kèm biện pháp ngoài gói:</p>
                    <ul class="mt-1.5 space-y-1.5">${isoItems}</ul>
                </div>`);
            }
            if (forbiddenList.length) {
                const forbidItems = forbiddenList
                    .map((item) => {
                        const inName = item?.ten_trong_goi || item?.ten_giai_phap_1 || "";
                        const outName = item?.ten_ngoai_goi || item?.ten_giai_phap_2 || "";
                        const reason = item?.ly_do || item?.ly_do_khoa_hoc || "";
                        return `<li class="rounded bg-red-50/70 p-2">
                            <p class="font-semibold text-red-900">⛔ Không pha/phun chung <strong>${escapeHtml(inName)}</strong> với <strong>${escapeHtml(outName)}</strong>.</p>
                            <p class="mt-0.5 text-slate-600">${escapeHtml(reason)}</p>
                        </li>`;
                    })
                    .join("");
                blocks.push(`<div class="rounded-lg border border-red-200 bg-white p-2.5">
                    <p class="font-bold text-red-800">🚫 Tuyệt đối không pha chung với biện pháp ngoài gói:</p>
                    <ul class="mt-1.5 space-y-1.5">${forbidItems}</ul>
                </div>`);
            }

            if (blocks.length) {
                const topSpacing = solutionsGuideHtml ? "mt-3 border-t border-slate-200 pt-3" : "";
                combinationGuideHtml = `<div class="${topSpacing} space-y-2">
                    <p class="text-xs font-bold uppercase tracking-wide text-emerald-900">2. Khả năng kết hợp &amp; Tránh pha chung</p>
                    <div class="space-y-2">${blocks.join("")}</div>
                </div>`;
            }
        }

        return `<details class="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs text-slate-700">
            <summary class="cursor-pointer font-bold text-primary">Xem hướng dẫn sử dụng &amp; Lưu ý phối hợp</summary>
            <div class="mt-2.5">
                ${solutionsGuideHtml}
                ${combinationGuideHtml}
            </div>
        </details>`;
    }

    function renderMultiPestDssPlans(dssData) {
        const plans = dssData?.top_3_phac_do || [];
        const baseline = Number(dssData?.baseline_chi_phi || 0);
        const speciesCount = (dssData?.danh_sach_loai || []).length;
        const totalValidPlans = Number(
            dssData?.thong_ke_pheu_loc?.so_phuong_an_hop_le ??
                dssData?.danh_sach_phuong_an_hop_le?.length ??
                plans.length
        );

        const warnings = [];
        if (dssData?.canh_bao_mat_do_cao) {
            warnings.push(
                `<div class="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-semibold text-amber-900">⚠️ <strong>Cảnh báo mật độ cao:</strong> ${escapeHtml(dssData.canh_bao_mat_do_cao)}</div>`
            );
        }
        if (dssData?.canh_bao_du_phong) {
            warnings.push(
                `<div class="rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs font-semibold text-red-900">🚨 <strong>Phương án dự phòng:</strong> ${escapeHtml(dssData.canh_bao_du_phong)}</div>`
            );
        }

        const plansHtml = plans.length
            ? plans
                  .map((plan) => {
                      const solutionsList = (plan.giai_phap || [])
                          .map((sol) => {
                              const scopeNames =
                                  Array.isArray(sol.pham_vi_loai) && sol.pham_vi_loai.length
                                      ? sol.pham_vi_loai
                                      : plan.pham_vi_loai || [];
                              const scopeBadges = scopeNames
                                  .map(
                                      (name) =>
                                          `<span class="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">Trị: ${escapeHtml(name)}</span>`
                                  )
                                  .join("");
                              const solCong = formatCongCost(sol.chi_phi_moi_hecta);
                              const solCongText = solCong ? ` (~${solCong} đ/công 1.000m²)` : "";
                              const safeSpan =
                                  sol.diem_an_toan_moi_truong != null
                                      ? `<span>An toàn: <strong>${escapeHtml(sol.diem_an_toan_moi_truong)}/10</strong></span>`
                                      : "";
                              return `<div class="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                                  <div class="flex flex-wrap items-start justify-between gap-2">
                                      <p class="text-sm font-bold text-slate-900">🛡️ ${escapeHtml(sol.ten_giai_phap)}</p>
                                      <div class="flex flex-wrap gap-1">${scopeBadges}</div>
                                  </div>
                                  <div class="mt-1.5 flex flex-wrap gap-3 text-xs text-slate-600">
                                      <span>Chi phí: <strong>${formatCurrency(sol.chi_phi_moi_hecta)} đ/ha</strong><span class="text-slate-500">${escapeHtml(solCongText)}</span></span>
                                      <span>Thời gian phát huy: <strong>${escapeHtml(sol.so_ngay_tac_dung)} ngày</strong></span>
                                      ${safeSpan}
                                  </div>
                              </div>`;
                          })
                          .join("");

                      let baselineHtml = "";
                      if (plan.hien_thi_tiet_kiem === true && speciesCount > 1) {
                          if (plan.tiet_kiem && Number(plan.tiet_kiem.so_tien) > 0) {
                              baselineHtml = `<div class="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-900">
                                  <span>💰 Tiết kiệm ${formatCurrency(plan.tiet_kiem.so_tien)} đ/ha (${escapeHtml(plan.tiet_kiem.phan_tram)}%) so với chi phí nếu đánh lẻ từng loài: ${formatCurrency(baseline)} đ/ha (Baseline)</span>
                              </div>`;
                          } else if (plan.chi_phi_tang_them) {
                              baselineHtml = `<div class="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900">
                                  <span>🌱 ${escapeHtml(plan.chi_phi_tang_them)}</span>
                              </div>`;
                          } else if (plan.tiet_kiem && Number(plan.tiet_kiem.so_tien) === 0) {
                              baselineHtml = `<div class="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">
                                  <span>Chi phí tương đương đánh lẻ từng loài: ${formatCurrency(baseline)} đ/ha (Baseline)</span>
                              </div>`;
                          }
                      }

                      const schedule = Array.isArray(plan.lich_trinh_cach_ly) ? plan.lich_trinh_cach_ly : [];
                      let scheduleOrCoordinationHtml = "";
                      if (schedule.length) {
                          const stepsHtml = schedule
                              .map(
                                  (step, idx) => `<div class="rounded-lg bg-white/90 p-2.5 shadow-sm">
                                      <p class="font-semibold text-slate-900">Bước ${idx + 1}: Làm trước <span class="text-primary">${escapeHtml(step.lam_truoc_ten)}</span> ➔ Cách <strong>${escapeHtml(step.so_ngay_cach_ly)} ngày</strong> (bắt đầu từ ngày thứ ${escapeHtml(step.ngay_bat_dau_sau)}) ➔ Làm sau <span class="text-primary">${escapeHtml(step.lam_sau_ten)}</span></p>
                                      <p class="mt-1 text-slate-600"><em>Lý do khoa học:</em> ${escapeHtml(step.ly_do)}</p>
                                  </div>`
                              )
                              .join("");
                          scheduleOrCoordinationHtml = `<div class="mt-3 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-950">
                                <p class="font-bold text-amber-900">⏳ Lịch trình cách ly bắt buộc giữa các biện pháp:</p>
                                <div class="mt-2 space-y-2">${stepsHtml}</div>
                            </div>`;
                      } else if ((plan.giai_phap || []).length >= 2 && plan.trang_thai_phoi_hop) {
                          scheduleOrCoordinationHtml = `<div class="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2.5 text-xs font-medium text-emerald-900">
                                ✅ <strong>Trạng thái phối hợp:</strong> ${escapeHtml(plan.trang_thai_phoi_hop)}
                            </div>`;
                      }

                      const safetyScore =
                          plan.diem_an_toan_sinh_thai ??
                          plan.giai_phap?.[0]?.diem_an_toan_moi_truong ??
                          (plan.diem_tieu_chi?.an_toan != null ? (Number(plan.diem_tieu_chi.an_toan) * 10).toFixed(1) : "-");

                      const rankNum = Number(plan.hang ?? plan.xep_hang ?? 1);
                      const ahpScoreNum = Number(plan.diem_ahp ?? 0);
                      const priorityPercent = (ahpScoreNum * 100).toFixed(2).replace(".", ",");
                      const priorityLabel = `${priorityPercent}% mức độ ưu tiên (AHP: ${ahpScoreNum.toFixed(4)} — Hạng #${rankNum} trong ${totalValidPlans} phương án)`;

                      const tieBreakHtml = plan.ghi_chu_pha_hoa
                          ? `<p class="mt-1 text-[11px] font-medium text-amber-800">⚖️ ${escapeHtml(plan.ghi_chu_pha_hoa)}</p>`
                          : "";

                      const summaryReasonHtml = plan.ly_do_chon_tom_tat
                          ? `<p class="mt-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-950">💡 <strong>Vì sao được chọn:</strong> ${escapeHtml(plan.ly_do_chon_tom_tat)}</p>`
                          : "";

                      const totalCongCost = formatCongCost(plan.tong_chi_phi);
                      const totalCongHtml = totalCongCost
                          ? `<span class="mt-0.5 block text-[11px] font-semibold text-emerald-800">(~${escapeHtml(totalCongCost)} đ/công 1.000m²)</span>`
                          : "";

                      const usageAndComboDetailsHtml = renderPlanUsageAndCombinationDetailsHtml(plan);

                      return `<article class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                              <div class="flex items-center gap-2">
                                  <span class="rounded-lg bg-primary px-2.5 py-1 text-xs font-bold text-white">Hạng #${escapeHtml(rankNum)}</span>
                                  <span class="text-sm font-bold text-slate-900">Gói phác đồ sinh học (${(plan.giai_phap || []).length} biện pháp)</span>
                              </div>
                              <div class="text-right">
                                  <strong class="text-xs sm:text-sm text-primary">${escapeHtml(priorityLabel)}</strong>
                                  ${tieBreakHtml}
                              </div>
                          </div>
                          ${summaryReasonHtml}
                          <div class="mt-3 space-y-2">${solutionsList}</div>
                          <div class="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-2.5 text-center text-xs">
                              <div>
                                  <span class="block text-slate-500">Tổng chi phí</span>
                                  <strong class="text-slate-900">${formatCurrency(plan.tong_chi_phi)} đ/ha</strong>
                                  ${totalCongHtml}
                              </div>
                              <div><span class="block text-slate-500">Tổng thời gian</span><strong class="text-slate-900">${escapeHtml(plan.thoi_gian_phat_huy_toi_da)} ngày</strong></div>
                              <div><span class="block text-slate-500">An toàn sinh thái</span><strong class="text-emerald-700">${escapeHtml(safetyScore)} / 10</strong></div>
                          </div>
                          ${baselineHtml}
                          ${scheduleOrCoordinationHtml}
                          ${usageAndComboDetailsHtml}
                      </article>`;
                  })
                  .join("")
            : '<p class="text-sm text-slate-500">Chưa có phác đồ thỏa mãn.</p>';

        const warnBlock = warnings.length
            ? `${warnings.join("<div class='my-2'></div>")}<div class='mt-3'></div>`
            : "";
        return `${warnBlock}<div class="space-y-3">${plansHtml}</div>`;
    }

    function renderStep3RejectedDetailsHtml(dssData) {
        const conflictPkgs = Array.isArray(dssData?.goi_bi_loai_xung_dot) ? dssData.goi_bi_loai_xung_dot : [];
        const densityPkgs = Array.isArray(dssData?.goi_bi_loai_mat_do) ? dssData.goi_bi_loai_mat_do : [];
        const totalRejected = conflictPkgs.length + densityPkgs.length;
        if (!totalRejected) return "";

        const conflictItemsHtml = conflictPkgs
            .map((pkg) => {
                const names = Array.isArray(pkg?.ten_cac_bien_phap) ? pkg.ten_cac_bien_phap.join(" + ") : "";
                const violationType =
                    pkg?.loai_vi_pham === "ChuTrinhCachLy" ? "Chu trình cách ly" : "Cấm dùng chung";
                return `<li class="rounded border border-red-200 bg-white p-2">
                    <p class="font-bold text-red-800">⛔ [${escapeHtml(violationType)}] ${escapeHtml(names)}</p>
                    <p class="mt-0.5 text-slate-600">${escapeHtml(pkg?.ly_do || "")}</p>
                </li>`;
            })
            .join("");

        const densityItemsHtml = densityPkgs
            .map((pkg) => {
                const names = Array.isArray(pkg?.ten_cac_bien_phap) ? pkg.ten_cac_bien_phap.join(" + ") : "";
                const days = pkg?.tong_thoi_gian_ngay ?? ">= 7";
                return `<li class="rounded border border-amber-200 bg-white p-2">
                    <p class="font-bold text-amber-900">⏱️ [Tác động chậm: ${escapeHtml(days)} ngày] ${escapeHtml(names)}</p>
                    <p class="mt-0.5 text-slate-600">${escapeHtml(pkg?.ly_do || "")}</p>
                </li>`;
            })
            .join("");

        return `<details class="mt-2 rounded-lg border border-amber-300 bg-white/90 p-2 text-xs">
            <summary class="cursor-pointer font-bold text-amber-900">Xem chi tiết ${totalRejected} phương án đã loại và lý do</summary>
            <ul class="mt-2 space-y-1.5 text-[11px] leading-4">
                ${conflictItemsHtml}
                ${densityItemsHtml}
            </ul>
        </details>`;
    }

    function renderFunnelStepsHtml(dssData) {
        const stats = dssData?.thong_ke_pheu_loc;
        if (!stats) return "";
        const soLoai = Number(stats.so_loai_xu_ly ?? (dssData?.danh_sach_loai || []).length);
        const tongLuot = Number(stats.tong_luot_giai_phap_don_loai ?? 0);
        const soGoiSetCover = Number(stats.so_goi_sau_set_cover ?? 0);
        const loaiXungDot = Number(stats.so_goi_bi_loai_xung_dot ?? 0);
        const loaiMatDo = Number(stats.so_goi_bi_loai_mat_do ?? 0);
        const tongBiLoai = loaiXungDot + loaiMatDo;
        const soHopLe = Number(stats.so_phuong_an_hop_le ?? (dssData?.danh_sach_phuong_an_hop_le || []).length);
        const topCount = Math.min(3, soHopLe);
        const step3DetailsHtml = renderStep3RejectedDetailsHtml(dssData);

        return `
            <div class="mt-4 rounded-xl border border-emerald-200 bg-white p-3.5 shadow-sm">
                <p class="text-xs font-bold uppercase tracking-wider text-primary">Phễu lọc 4 bước minh bạch hóa quyết định (Explainable DSS)</p>
                <div class="mt-2.5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                    <div class="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                        <span class="text-[11px] font-bold uppercase text-slate-500">Bước 1 · Giải pháp gốc</span>
                        <p class="mt-1 text-sm font-bold text-slate-900">${tongLuot} lượt giải pháp</p>
                        <p class="text-xs text-slate-600">Áp dụng cho ${soLoai} loài sâu hại trên ruộng</p>
                    </div>
                    <div class="rounded-lg border border-sky-200 bg-sky-50/70 p-2.5">
                        <span class="text-[11px] font-bold uppercase text-sky-800">Bước 2 · Gom gói tối giản</span>
                        <p class="mt-1 text-sm font-bold text-sky-950">Gom thành ${soGoiSetCover} phương án đủ trị cả ${soLoai} loài (Set Cover)</p>
                        <p class="mt-0.5 text-xs text-sky-800">Đã tự động gộp các biện pháp trị chung nhiều loài và bỏ cách ghép dư thừa</p>
                    </div>
                    <div class="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5">
                        <span class="text-[11px] font-bold uppercase text-amber-800">Bước 3 · Lọc xung đột &amp; mật độ</span>
                        <p class="mt-1 text-sm font-bold text-amber-950">Loại ${tongBiLoai} gói ➔ Còn ${soHopLe} gói sạch</p>
                        <p class="text-xs text-amber-800">CSP loại: ${loaiXungDot} · Mật độ cao loại: ${loaiMatDo}</p>
                        ${step3DetailsHtml}
                    </div>
                    <div class="rounded-lg border border-emerald-300 bg-emerald-50 p-2.5">
                        <span class="text-[11px] font-bold uppercase text-emerald-800">Bước 4 · Xếp hạng AHP</span>
                        <p class="mt-1 text-sm font-bold text-primary">Chấm điểm ${soHopLe} gói ➔ Top ${topCount}</p>
                        <p class="text-xs text-emerald-800">Tối ưu 4 tiêu chí theo trọng số của bác</p>
                    </div>
                </div>
            </div>
        `;
    }

    function renderAllValidPlansTableHtml(dssData) {
        const allPlans = Array.isArray(dssData?.danh_sach_phuong_an_hop_le)
            ? dssData.danh_sach_phuong_an_hop_le
            : dssData?.top_3_phac_do || [];
        if (!allPlans.length) return "";

        const rowsHtml = allPlans
            .map((plan) => {
                const rank = Number(plan.hang ?? plan.xep_hang ?? 1);
                const isTop3 = plan.thuoc_top_3 != null ? Boolean(plan.thuoc_top_3) : rank <= 3;
                const rowClass = isTop3 ? "bg-emerald-50/75 font-medium" : "bg-white";
                const topBadge = isTop3
                    ? `<span class="ml-1.5 inline-block rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-white">Top 3</span>`
                    : "";
                const solNames = (plan.giai_phap || [])
                    .map((sol) => {
                        const scope =
                            Array.isArray(sol.pham_vi_loai) && sol.pham_vi_loai.length
                                ? ` <span class="text-[11px] text-emerald-700">(${escapeHtml(sol.pham_vi_loai.join(", "))})</span>`
                                : "";
                        return `<div class="leading-5">• ${escapeHtml(sol.ten_giai_phap)}${scope}</div>`;
                    })
                    .join("");
                const tieBreakNote = plan?.ghi_chu_pha_hoa
                    ? `<div class="mt-1 inline-block rounded bg-amber-100/80 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">⚖️ ${escapeHtml(plan.ghi_chu_pha_hoa)}</div>`
                    : "";
                const effRaw =
                    plan.diem_hieu_qua_trung_binh != null
                        ? `${Number(plan.diem_hieu_qua_trung_binh).toFixed(2)}/10`
                        : `${(Number(plan.diem_tieu_chi?.hieu_qua ?? 0) * 100).toFixed(1)}%`;
                const safetyScore =
                    plan.diem_an_toan_sinh_thai ??
                    plan.giai_phap?.[0]?.diem_an_toan_moi_truong ??
                    "-";

                return `<tr class="${rowClass} transition-colors hover:bg-emerald-100/50">
                    <td class="whitespace-nowrap px-3 py-2.5 text-xs font-bold text-slate-800">#${escapeHtml(rank)}${topBadge}</td>
                    <td class="px-3 py-2.5 text-xs text-slate-800">${solNames}${tieBreakNote}</td>
                    <td class="whitespace-nowrap px-3 py-2.5 text-center text-xs text-slate-700">${escapeHtml(effRaw)}</td>
                    <td class="whitespace-nowrap px-3 py-2.5 text-right text-xs font-semibold text-slate-800">${formatCurrency(plan.tong_chi_phi)} đ/ha</td>
                    <td class="whitespace-nowrap px-3 py-2.5 text-center text-xs text-slate-700">${escapeHtml(plan.thoi_gian_phat_huy_toi_da)} ngày</td>
                    <td class="whitespace-nowrap px-3 py-2.5 text-center text-xs font-semibold text-emerald-800">${escapeHtml(safetyScore)}/10</td>
                    <td class="whitespace-nowrap px-3 py-2.5 text-right text-xs font-bold text-primary">${Number(plan.diem_ahp ?? 0).toFixed(4)}</td>
                </tr>`;
            })
            .join("");

        return `
            <details class="mt-4 rounded-xl border border-slate-200 bg-white p-3.5 text-sm shadow-sm">
                <summary class="cursor-pointer font-bold text-emerald-900">Xem bảng so sánh đầy đủ ${allPlans.length} phương án hợp lệ sau lọc</summary>
                <div class="mt-3 overflow-x-auto rounded-xl border border-slate-200">
                    <table class="min-w-full divide-y divide-slate-200 text-left text-xs">
                        <thead class="bg-slate-100 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                            <tr>
                                <th class="px-3 py-2.5">Hạng</th>
                                <th class="px-3 py-2.5">Tên biện pháp trong gói</th>
                                <th class="px-3 py-2.5 text-center">Hiệu quả</th>
                                <th class="px-3 py-2.5 text-right">Tổng chi phí</th>
                                <th class="px-3 py-2.5 text-center">Thời gian</th>
                                <th class="px-3 py-2.5 text-center">An toàn</th>
                                <th class="px-3 py-2.5 text-right">Điểm AHP</th>
                            </tr>
                        </thead>
                        <tbody class="divide-y divide-slate-100">${rowsHtml}</tbody>
                    </table>
                </div>
            </details>
        `;
    }

    function renderConflictsAndIncompatibilitiesHtml(dssData) {
        const hasStep3ConflictPackages = Array.isArray(dssData?.goi_bi_loai_xung_dot);
        const legacyBlockedInPackages =
            !hasStep3ConflictPackages && Array.isArray(dssData?.xung_dot_da_loc)
                ? dssData.xung_dot_da_loc
                : [];
        const relatedIncompatibilities = Array.isArray(dssData?.khuyen_cao_tuong_ky_lien_quan)
            ? dssData.khuyen_cao_tuong_ky_lien_quan
            : [];

        if (!legacyBlockedInPackages.length && !relatedIncompatibilities.length) {
            return "";
        }

        const blockedSection = legacyBlockedInPackages.length
            ? `<div class="space-y-2">
                <p class="text-xs font-bold text-red-800">⛔ Gói vi phạm xung đột đã bị tầng CSP loại bỏ (${legacyBlockedInPackages.length}):</p>
                ${legacyBlockedInPackages
                    .map(
                        (c) => `<div class="rounded-lg border border-red-200 bg-white p-2.5 shadow-sm">
                            <p class="font-bold text-red-700">${escapeHtml(c.ten_giai_phap_1)} + ${escapeHtml(c.ten_giai_phap_2)}</p>
                            <p class="mt-1 text-slate-600">${escapeHtml(c.ly_do_khoa_hoc)}</p>
                        </div>`
                    )
                    .join("")}
            </div>`
            : "";

        const relatedDivider = legacyBlockedInPackages.length ? "mt-3 border-t border-amber-200 pt-3" : "";
        const relatedSection = relatedIncompatibilities.length
            ? `<div class="space-y-2 ${relatedDivider}">
                <p class="text-xs font-bold text-amber-900">⚠️ Khuyến cáo tương kỵ phối trộn cho các loài trên ruộng (${relatedIncompatibilities.length}):</p>
                ${relatedIncompatibilities
                    .map(
                        (c) => `<div class="rounded-lg border border-amber-200 bg-white p-2.5 shadow-sm">
                            <p class="font-bold text-amber-900">Không pha/phun chung: ${escapeHtml(c.ten_giai_phap_1)} + ${escapeHtml(c.ten_giai_phap_2)}</p>
                            <p class="mt-1 text-slate-600">${escapeHtml(c.ly_do_khoa_hoc)}</p>
                        </div>`
                    )
                    .join("")}
            </div>`
            : "";

        const summaryParts = [];
        if (relatedIncompatibilities.length) {
            summaryParts.push(`Khuyến cáo tương kỵ phối trộn cho các loài trên ruộng (${relatedIncompatibilities.length})`);
        }
        if (legacyBlockedInPackages.length) {
            summaryParts.push(`Xung đột đã tự động lọc bỏ (${legacyBlockedInPackages.length})`);
        }

        return `
            <details class="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-sm">
                <summary class="cursor-pointer font-semibold text-amber-900">${escapeHtml(summaryParts.join(" · "))}</summary>
                <div class="mt-3 text-xs text-slate-700">
                    ${blockedSection}
                    ${relatedSection}
                </div>
            </details>
        `;
    }

    function renderPairwiseAHP(dssData) {
        const results = $("#pairwise-ahp-results");
        if (!results) return;
        const weights = dssData?.trong_so_ahp || dssData?.weights || {};
        const cr = Number(dssData?.cr_ahp ?? dssData?.cr ?? 0);
        const speciesList = dssData?.danh_sach_loai || [];
        const baseline = Number(dssData?.baseline_chi_phi || 0);
        const baselineHeaderHtml =
            speciesList.length > 1
                ? `<p><span class="text-slate-500">Chi phí nếu đánh lẻ từng loài:</span> <strong>${formatCurrency(baseline)} đ/ha (Baseline)</strong></p>`
                : `<p><span class="text-slate-500">Chế độ:</span> <strong>Đơn loài</strong></p>`;

        results.innerHTML = `
            <div class="grid gap-2 text-sm sm:grid-cols-3">
                <p><span class="text-slate-500">Chỉ số nhất quán CR:</span> <strong>${cr.toFixed(4)}</strong> <span class="text-xs text-emerald-700">(Hợp lệ &le; 0.10)</span></p>
                <p><span class="text-slate-500">Số loài xử lý:</span> <strong>${speciesList.length} loài</strong></p>
                ${baselineHeaderHtml}
            </div>
            ${renderFunnelStepsHtml(dssData)}
            <h3 class="mt-4 font-bold text-primary">Top 3 phác đồ sinh học tổng hợp</h3>
            <div class="mt-3">
                ${renderMultiPestDssPlans(dssData)}
            </div>
            ${renderAllValidPlansTableHtml(dssData)}
            <details class="mt-4 rounded-xl border border-slate-200 bg-white p-3.5 text-sm">
                <summary class="cursor-pointer font-semibold text-slate-700">Xem trọng số tiêu chí</summary>
                <div class="mt-2 grid gap-1.5 rounded-lg bg-slate-50 p-3 text-slate-600 sm:grid-cols-2">
                    ${Object.entries(weights)
                        .map(
                            ([name, value]) =>
                                `<span>${escapeHtml(CRITERIA_LABELS[name] || name)}: <strong>${Number(value).toFixed(4)}</strong></span>`
                        )
                        .join("")}
                </div>
            </details>
            ${renderConflictsAndIncompatibilitiesHtml(dssData)}
        `;
        results.classList.remove("hidden");

        const ahpList = $("#ahp-list");
        if (ahpList) {
            ahpList.innerHTML = renderMultiPestDssPlans(dssData);
        }
    }

    function renderCitation(item) {
        const sourceUrl = safeHttpUrl(item.nguon_trich_dan);
        const sourceLink = sourceUrl
            ? `<a class="inline-flex rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">📖 Xem bài viết/tài liệu gốc</a>`
            : '<span class="text-xs text-slate-500">Chưa có URL nguồn hợp lệ.</span>';
        const note = item.ghi_chu_trich_dan
            ? `<p class="mt-1 text-xs italic leading-5 text-slate-500">${escapeHtml(item.ghi_chu_trich_dan)}</p>`
            : '<p class="mt-1 text-xs italic text-slate-500">Chưa có ghi chú định vị trích dẫn.</p>';
        return `<div class="mt-3 border-t border-slate-100 pt-2">${sourceLink}${note}</div>`;
    }

    function formatDensityLabel(matDo) {
        const val = Number(matDo);
        if (val === 1) return "Thấp (1)";
        if (val === 2) return "Trung bình (2)";
        if (val === 3) return "Cao (3)";
        return String(matDo ?? "-");
    }

    function formatOutcomeLabel(ketQua) {
        const map = { tot: "Tốt", trung_binh: "Trung bình", kem: "Kém", chua_danh_gia: "Chưa đánh giá" };
        return map[ketQua] || ketQua || "Đã ghi nhận";
    }

    function renderKnnCardsHtml(cases) {
        if (!Array.isArray(cases) || !cases.length) {
            return '<p class="text-sm text-slate-500">Chưa có dữ liệu KNN tương đồng.</p>';
        }
        return cases
            .map((item) => {
                const similarityText =
                    item.similarity_percent != null
                        ? `${Number(item.similarity_percent).toFixed(1)}%`
                        : item.similarity || `${(Number(item.do_tuong_dong ?? 0) * 100).toFixed(1)}%`;
                const speciesBadge = item.ten_sau_hai
                    ? `<span class="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">🐛 ${escapeHtml(item.ten_sau_hai)}</span>`
                    : "";
                return `<article class="rounded-lg border border-slate-200 bg-white p-3.5 text-sm shadow-sm">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex flex-wrap items-center gap-2">
                            <strong>Ca #${escapeHtml(item.ma_lich_su ?? "-")}</strong>
                            ${speciesBadge}
                        </div>
                        <strong class="text-primary">Độ giống với ruộng bác: ${escapeHtml(similarityText)} (Gower)</strong>
                    </div>
                    <p class="mt-2 leading-6 text-slate-700">
                        Điều kiện thực địa: nhiệt độ <strong>${escapeHtml(item.nhiet_do ?? "-")}°C</strong>, độ ẩm <strong>${escapeHtml(item.do_am ?? "-")}%</strong>, mật độ <strong>${escapeHtml(item.mat_do_nhan ?? formatDensityLabel(item.mat_do))}</strong>.
                        Đã áp dụng <strong>${escapeHtml(item.ten_giai_phap || item.giai_phap || "Chưa ghi nhận")}</strong> — Kết quả: <strong>${escapeHtml(formatOutcomeLabel(item.ket_qua))}</strong>.
                    </p>
                    ${renderCitation(item)}
                </article>`;
            })
            .join("");
    }

    function renderKNN(cases, dssData = null) {
        const container = $("#knn-results");
        if (container) {
            const soLoaiXuLy = Number(
                dssData?.thong_ke_pheu_loc?.so_loai_xu_ly ??
                    dssData?.danh_sach_loai?.length ??
                    state.finalizedSession?.danh_sach_ma_sau_hai?.length ??
                    0
            );
            const subtitleHtml =
                soLoaiXuLy > 3
                    ? `<p class="mt-1 text-sm font-medium text-sky-900">Đang hiển thị 3 ca lịch sử tương đồng nhất cho 3 loài chiếm số lượng cao nhất trong ${escapeHtml(soLoaiXuLy)} loài phát hiện (đo bằng khoảng cách Gower trên 5 đặc trưng ruộng đồng).</p>`
                    : `<p class="mt-1 text-sm text-slate-600">Hệ thống đối chiếu đồng thời các loài sâu hại trong phiên với cơ sở dữ liệu lịch sử (đo bằng khoảng cách Gower trên 5 đặc trưng ruộng đồng).</p>`;
            container.innerHTML = `
                <h3 class="font-bold text-primary">Gợi ý từ lịch sử canh tác (3 ca tương đồng Gower KNN)</h3>
                ${subtitleHtml}
                <div class="mt-3 space-y-2.5">${renderKnnCardsHtml(cases)}</div>
            `;
            container.classList.remove("hidden");
        }
        ["#knn-list", "#knn-modal-content"].forEach((selector) => {
            const el = $(selector);
            if (el) el.innerHTML = renderKnnCardsHtml(cases);
        });
    }

    async function runPairwiseAHP(event) {
        event.preventDefault();
        const button = $("#pairwise-ahp-submit");
        const status = $("#pairwise-ahp-status");
        const pestIds = state.finalizedSession?.danh_sach_ma_sau_hai || [];
        if (!pestIds.length) {
            status.className = "text-center text-sm text-red-600";
            status.textContent = "Chưa có loài sâu hại nào được chốt trong phiên để chạy DSS.";
            status.classList.remove("hidden");
            return;
        }

        const comparisons = Array.from({ length: 6 }, (_, index) =>
            bipolarToSaaty($(`#ahp-slider-${index}`)?.value || 0)
        );
        const matrix4x4 = buildAhpMatrixFromComparisons(comparisons);
        const check = evaluateAhpConsistency(matrix4x4);

        clearAHPConflict();
        if (check.cr > 0.1) {
            const pairNames = [
                "Hiệu quả vs Chi phí",
                "Hiệu quả vs Thời gian",
                "Hiệu quả vs An toàn",
                "Chi phí vs Thời gian",
                "Chi phí vs An toàn",
                "Thời gian vs An toàn",
            ];
            highlightAhpSliderError(
                check.worstSliderIndex,
                `Đánh giá AHP đang mâu thuẫn (CR = ${check.cr.toFixed(4)} > 0.10). Bác vui lòng điều chỉnh nhẹ thanh trượt "${pairNames[check.worstSliderIndex]}" được tô đỏ về gần mức cân bằng hơn.`
            );
            return;
        }

        const context = getKNNContext();
        button.disabled = true;
        status.className = "text-center text-sm text-slate-500";
        status.textContent = "Đang chạy Set Cover, lọc xung đột CSP, xếp hạng AHP và truy xuất Gower KNN...";
        status.classList.remove("hidden");

        try {
            const response = await fetch("/api/dss", {
                method: "POST",
                headers: { "Content-Type": "application/json", ...authHeaders() },
                body: JSON.stringify({
                    ma_phien: state.finalizedSession?.ma_phien ?? null,
                    danh_sach_ma_sau_hai: pestIds,
                    so_luong_theo_loai: state.finalizedSession?.so_luong_theo_loai || {},
                    mat_do: context.mat_do,
                    nhiet_do: context.nhiet_do,
                    do_am: context.do_am,
                    giai_doan_lua: context.giai_doan_lua,
                    mua_vu: context.mua_vu,
                    ma_tran_ahp: matrix4x4,
                }),
            });

            if (!response.ok) {
                throw new Error(await readError(response));
            }
            const payload = await response.json();
            const dssData = payload.data || payload;
            renderPairwiseAHP(dssData);
            renderKNN(dssData.knn || [], dssData);
            status.className = "text-center text-sm font-semibold text-emerald-700";
            status.textContent = "Đã hoàn tất phân tích DSS đa sâu hại!";
            $("#pairwise-ahp-results")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        } catch (error) {
            status.className = "text-center text-sm text-red-600";
            status.textContent = error instanceof Error ? error.message : String(error);
            $("#pairwise-ahp-results")?.classList.add("hidden");
        } finally {
            button.disabled = false;
        }
    }

    // =========================================================================
    // 3. NHẬT KÝ ĐA LOÀI (/history) & ĐỒNG BỘ NÚT ⚡ CHẠY DSS ĐẦY ĐỦ TẬP P
    // =========================================================================

    function historyImageUrl(path) {
        if (!path) return "";
        if (String(path).startsWith("data:image/")) return String(path);
        const external = safeHttpUrl(path);
        if (external) return external;
        const normalized = String(path).replace(/^\/+/, "");
        const staticPath = normalized.replace(/^(?:Code\/)?static\//, "");
        return `/static/${staticPath}`;
    }

    function extractSessionSpeciesList(item) {
        const ai = item.ket_qua_ai || {};
        if (Array.isArray(ai.danh_sach_loai) && ai.danh_sach_loai.length) {
            return ai.danh_sach_loai.map((sp) => {
                const info = SPECIES_BY_PEST_ID[Number(sp.ma_sau_hai)] || SPECIES_BY_YOLO[sp.ma_lop_yolo] || {};
                return {
                    ma_sau_hai: Number(sp.ma_sau_hai || info.ma_sau_hai || 1),
                    ma_lop_yolo: sp.ma_lop_yolo || info.ma_lop_yolo || "rice_leaf_roller",
                    ten_tieng_viet: sp.ten_tieng_viet || sp.ten_sau_hai || info.ten_tieng_viet || sp.ma_lop_yolo,
                    so_luong: Number(sp.so_luong || 1),
                };
            });
        }
        const rawObjects = ai.detections || ai["danh_sách_đối_tượng"] || [];
        const grouped = new Map();
        for (const obj of rawObjects) {
            const info = SPECIES_BY_CLASS_ID[Number(obj.class_id)] || SPECIES_BY_YOLO[obj.ma_lop_yolo];
            if (!info) continue;
            const current = grouped.get(info.ma_sau_hai) || {
                ma_sau_hai: info.ma_sau_hai,
                ma_lop_yolo: info.ma_lop_yolo,
                ten_tieng_viet: info.ten_tieng_viet,
                so_luong: 0,
            };
            current.so_luong += 1;
            grouped.set(info.ma_sau_hai, current);
        }
        return Array.from(grouped.values());
    }

    function extractSessionImageUrls(item) {
        const ai = item.ket_qua_ai || {};
        const urls = [];
        if (Array.isArray(ai.images)) {
            for (const img of ai.images) {
                if (img && typeof img === "object") {
                    if (img.result_url) urls.push(historyImageUrl(img.result_url));
                    else if (img.original_url) urls.push(historyImageUrl(img.original_url));
                } else if (typeof img === "string") {
                    urls.push(historyImageUrl(img));
                }
            }
        }
        if (!urls.length) {
            const fallback = item.duong_dan_anh_ket_qua || ai["đường_dẫn_ảnh_kết_quả"] || item.duong_dan_anh_goc;
            if (fallback) urls.push(historyImageUrl(fallback));
        }
        return urls.filter(Boolean);
    }

    function showHistoryEmptyState(empty) {
        $("#history-empty-state")?.classList.toggle("hidden", !empty);
        $("#history-table-container")?.classList.toggle("hidden", empty);
    }

    function filterHistoryRows() {
        const query = ($("#history-search")?.value || "").trim().toLowerCase();
        if (!query) {
            renderHistoryRows(state.historyItems);
            return;
        }
        renderHistoryRows(
            state.historyItems.filter((item) => {
                const species = extractSessionSpeciesList(item);
                const searchable = [
                    item.ma_phien,
                    ...species.flatMap((sp) => [sp.ten_tieng_viet, sp.ma_lop_yolo]),
                ]
                    .filter(Boolean)
                    .join(" ")
                    .toLowerCase();
                return searchable.includes(query);
            })
        );
    }

    function renderHistoryRows(items) {
        const body = $("#history-table-body");
        if (!body) return;
        const count = $("#history-count");
        if (count) count.textContent = `${items.length} ca đã lưu`;
        if (!items.length) {
            showHistoryEmptyState(true);
            return;
        }
        showHistoryEmptyState(false);

        body.innerHTML = items
            .map((item, index) => {
                const speciesList = extractSessionSpeciesList(item);
                const imageUrls = extractSessionImageUrls(item);
                const thumbUrl = imageUrls[0] || "";
                const speciesBadges = speciesList.length
                    ? speciesList
                          .map(
                              (sp) =>
                                  `<span class="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-800 ring-1 ring-emerald-200">${escapeHtml(sp.ten_tieng_viet)} (${escapeHtml(sp.so_luong)})</span>`
                          )
                          .join(" ")
                    : `<span class="text-slate-500">Chưa xác định</span>`;

                const ai = item.ket_qua_ai || {};
                const detections = ai.detections || ai["danh_sách_đối_tượng"] || [];
                const first = detections[0] || {};
                const rawConfidence = item.confidence ?? first.confidence ?? first["độ_tin_cậy"];
                const confidence = Number(rawConfidence);
                const percentage = Number.isFinite(confidence) ? (confidence <= 1 ? confidence * 100 : confidence) : null;
                const confidenceText = percentage != null ? `${percentage.toFixed(1)}%` : "Đã xác nhận";
                const confidenceStyle =
                    percentage == null
                        ? "bg-emerald-50 text-emerald-700"
                        : percentage >= 80
                          ? "bg-emerald-50 text-emerald-700"
                          : percentage >= 50
                            ? "bg-amber-50 text-amber-700"
                            : "bg-red-50 text-red-700";
                const confidenceLabel =
                    percentage == null
                        ? `${speciesList.length} loài`
                        : percentage >= 80
                          ? "Tin cậy cao"
                          : percentage >= 50
                            ? "Trung bình"
                            : "Tin cậy thấp";

                const date = item.ngay_tao ? new Date(item.ngay_tao).toLocaleString("vi-VN") : "-";
                const tempPart = item.nhiet_do != null ? `${escapeHtml(item.nhiet_do)}°C` : "";
                const sepPart = item.nhiet_do != null && item.do_am != null ? " · " : "";
                const humPart = item.do_am != null ? `${escapeHtml(item.do_am)}% ẩm` : "";
                const imgCountPart = imageUrls.length > 1 ? ` · ${imageUrls.length} ảnh` : "";
                const weather =
                    item.nhiet_do != null || item.do_am != null
                        ? `<div class="mt-1.5 text-xs text-slate-400">${tempPart}${sepPart}${humPart}${imgCountPart}</div>`
                        : "";

                const thumbHtml = thumbUrl
                    ? `<img src="${escapeHtml(thumbUrl)}" alt="Ảnh phiên quét ${escapeHtml(item.ma_phien)}" class="h-[60px] w-[60px] rounded-xl object-cover ring-1 ring-slate-200" loading="lazy">`
                    : '<div class="grid h-[60px] w-[60px] place-items-center rounded-xl bg-slate-100 text-slate-400"><span class="material-symbols-outlined">image</span></div>';
                const extraThumbBadge =
                    imageUrls.length > 1
                        ? `<span class="absolute -bottom-1 -right-1 rounded-full bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white">+${imageUrls.length - 1}</span>`
                        : "";

                return `<tr class="transition-colors hover:bg-emerald-50/40">
                    <td class="px-5 py-4 align-top">
                        <div class="relative inline-block">
                            ${thumbHtml}
                            ${extraThumbBadge}
                        </div>
                    </td>
                    <td class="px-5 py-4 align-top"><span class="font-mono text-xs font-semibold text-slate-500">#${escapeHtml(item.ma_phien || index + 1)}</span></td>
                    <td class="px-5 py-4 align-top"><div class="flex flex-wrap gap-1.5">${speciesBadges}</div>${weather}</td>
                    <td class="px-5 py-4 align-top"><span class="inline-flex flex-col items-start gap-0.5 rounded-full px-2.5 py-1 text-xs font-bold ${confidenceStyle}"><span>${confidenceText}</span><span class="text-[10px] font-medium">${confidenceLabel}</span></span></td>
                    <td class="px-5 py-4 align-top">
                        <div class="flex flex-wrap gap-2">
                            <button type="button" onclick="window.openHistoryDetailModal(${Number(item.ma_phien)})" class="rounded-lg bg-primary px-2.5 py-1.5 text-xs font-bold text-white hover:bg-primary-dark">👁️ Xem chi tiết</button>
                            <button type="button" onclick="window.openHistorySession(${Number(item.ma_phien)}, 'dss')" class="rounded-lg border border-primary px-2.5 py-1.5 text-xs font-bold text-primary hover:bg-emerald-50">⚡ Chạy DSS</button>
                            <button type="button" onclick="window.deleteHistorySession(${Number(item.ma_phien)})" class="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50">🗑️ Xóa</button>
                        </div>
                    </td>
                    <td class="px-5 py-4 align-top text-slate-500">${escapeHtml(date)}</td>
                </tr>`;
            })
            .join("");
    }

    window.openHistoryDetailModal = function (sessionId) {
        const item = state.historyItems.find((entry) => Number(entry.ma_phien) === Number(sessionId));
        if (!item) return;
        const modal = $("#history-detail-modal");
        const title = $("#history-detail-title");
        const meta = $("#history-detail-meta");
        const content = $("#history-detail-content");
        if (!modal || !title || !content) return;

        const speciesList = extractSessionSpeciesList(item);
        const imageUrls = extractSessionImageUrls(item);
        const date = item.ngay_tao ? new Date(item.ngay_tao).toLocaleString("vi-VN") : "-";

        title.textContent = `Phiên phân tích #${item.ma_phien}`;
        if (meta) {
            meta.textContent = `Thời gian: ${date} · Nhiệt độ: ${item.nhiet_do ?? "-"}°C · Độ ẩm: ${item.do_am ?? "-"}% · Số ảnh: ${imageUrls.length}`;
        }

        const galleryHtml = imageUrls.length
            ? `<div class="grid gap-3 sm:grid-cols-2">${imageUrls
                  .map(
                      (url, idx) =>
                          `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="group relative block overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                              <img src="${escapeHtml(url)}" alt="Ảnh tĩnh phiên #${item.ma_phien} - ${idx + 1}" class="aspect-video w-full object-contain transition group-hover:scale-105" loading="lazy">
                              <span class="absolute bottom-2 right-2 rounded-lg bg-slate-900/75 px-2 py-0.5 text-[11px] font-semibold text-white">Ảnh #${idx + 1}</span>
                          </a>`
                  )
                  .join("")}</div>`
            : `<p class="text-xs text-slate-500">Không có ảnh tĩnh lưu trữ.</p>`;

        const speciesHtml = speciesList
            .map(
                (sp) =>
                    `<span class="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-900">${escapeHtml(sp.ten_tieng_viet)}: ${escapeHtml(sp.so_luong)} cá thể</span>`
            )
            .join(" ");

        let dssHtml = "";
        if (item.ket_qua_dss && Array.isArray(item.ket_qua_dss.top_3_phac_do)) {
            const dss = item.ket_qua_dss;
            dssHtml = `
                <section class="space-y-3 border-t border-slate-100 pt-4">
                    <h3 class="text-base font-bold text-primary">Phác đồ DSS đa loài đã lưu</h3>
                    ${renderFunnelStepsHtml(dss)}
                    ${renderMultiPestDssPlans(dss)}
                    ${renderAllValidPlansTableHtml(dss)}
                    ${renderConflictsAndIncompatibilitiesHtml(dss)}
                    <div class="mt-4">
                        <h4 class="mb-2 font-bold text-slate-800">3 ca lịch sử tương đồng (Gower KNN)</h4>
                        <div class="space-y-2">${renderKnnCardsHtml(dss.knn || [])}</div>
                    </div>
                </section>
            `;
        } else {
            dssHtml = `<div class="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-600">
                Phiên quét này chưa lưu kết quả chạy DSS đa loài. Nhấn nút bên dưới để nạp đủ tập loài của phiên và chạy DSS ngay.
            </div>`;
        }

        content.innerHTML = `
            <section>
                <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Tập loài sâu hại trong phiên (${speciesList.length} loài)</h3>
                <div class="flex flex-wrap gap-2">${speciesHtml}</div>
            </section>
            <section>
                <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Thư viện ảnh tĩnh đã lưu (${imageUrls.length} ảnh)</h3>
                ${galleryHtml}
            </section>
            ${dssHtml}
            <div class="flex justify-end gap-3 border-t border-slate-100 pt-4">
                <button type="button" onclick="window.openHistorySession(${Number(item.ma_phien)}, 'dss')" class="rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-white hover:bg-primary-dark">⚡ Nạp toàn bộ tập loài &amp; Chạy DSS trên Trang chủ</button>
            </div>
        `;
        modal.classList.remove("hidden");
        modal.classList.add("flex");
    };

    function closeHistoryDetailModal() {
        const modal = $("#history-detail-modal");
        modal?.classList.add("hidden");
        modal?.classList.remove("flex");
    }

    window.deleteHistorySession = async function (sessionId) {
        if (!window.confirm("Bác có chắc muốn xóa phiên quét này không?")) return;
        try {
            const response = await fetch(`/api/history/${sessionId}`, { method: "DELETE", headers: authHeaders() });
            if (response.status === 401) return clearAuthenticatedUser();
            if (!response.ok) throw new Error(await readError(response));
            state.historyItems = state.historyItems.filter((item) => Number(item.ma_phien) !== Number(sessionId));
            filterHistoryRows();
        } catch (error) {
            window.alert(`Không thể xóa phiên quét: ${error.message}`);
        }
    };

    window.openHistorySession = function (sessionId, action = "dss") {
        const item = state.historyItems.find((entry) => Number(entry.ma_phien) === Number(sessionId));
        const speciesList = item ? extractSessionSpeciesList(item) : [];
        const pestIds = speciesList.map((sp) => Number(sp.ma_sau_hai));
        const countsByPest = Object.fromEntries(speciesList.map((sp) => [sp.ma_sau_hai, Number(sp.so_luong || 1)]));
        const imageUrls = item ? extractSessionImageUrls(item) : [];

        const syncPayload = {
            sessionId: Number(sessionId),
            action,
            ma_phien: Number(sessionId),
            danh_sach_ma_sau_hai: pestIds,
            so_luong_theo_loai: countsByPest,
            danh_sach_loai: speciesList,
            galleryImages: imageUrls,
            nhiet_do: item?.nhiet_do ?? null,
            do_am: item?.do_am ?? null,
            ket_qua_dss: item?.ket_qua_dss ?? null,
        };
        sessionStorage.setItem("pending_history_session", JSON.stringify(syncPayload));
        localStorage.setItem("pending_history_session", JSON.stringify(syncPayload));
        const params = new URLSearchParams({
            ma_phien: String(sessionId),
            action,
            pests: pestIds.join(","),
        });
        window.location.href = `/?${params.toString()}`;
    };

    async function loadHistory() {
        if (window.location.pathname !== "/history") return;
        const body = $("#history-table-body");
        const token = localStorage.getItem("auth_token");
        if (!token) {
            if (body) {
                showHistoryEmptyState(false);
                body.innerHTML = '<tr><td colspan="6" class="px-5 py-14 text-center text-slate-500">Vui lòng đăng nhập Google ở góc trên bên phải để xem nhật ký quét cá nhân.</td></tr>';
            }
            return;
        }
        if (body) {
            showHistoryEmptyState(false);
            body.innerHTML = '<tr><td colspan="6" class="px-5 py-14 text-center text-slate-500">Đang tải nhật ký...</td></tr>';
        }
        try {
            const response = await fetch("/api/history", { headers: authHeaders() });
            if (response.status === 401) {
                clearAuthenticatedUser();
                return;
            }
            if (!response.ok) throw new Error(await readError(response));
            const payload = await response.json();
            state.historyItems = payload.data || [];
            filterHistoryRows();
        } catch (error) {
            if (body) {
                body.innerHTML = `<tr><td colspan="6" class="px-5 py-14 text-center text-red-600">${escapeHtml(error.message)}</td></tr>`;
            }
        }
    }

    async function restoreHistorySession() {
        if (window.location.pathname !== "/") return;
        const rawPending =
            sessionStorage.getItem("pending_history_session") || localStorage.getItem("pending_history_session");
        const urlParams = new URLSearchParams(window.location.search);
        const querySessionId = urlParams.get("ma_phien");
        if (!rawPending && !querySessionId) return;

        sessionStorage.removeItem("pending_history_session");
        localStorage.removeItem("pending_history_session");

        try {
            let stored = rawPending ? JSON.parse(rawPending) : null;
            const targetSessionId = Number(stored?.ma_phien || stored?.sessionId || querySessionId);
            if ((!stored || !Array.isArray(stored.danh_sach_loai) || !stored.danh_sach_loai.length) && localStorage.getItem("auth_token") && targetSessionId) {
                const response = await fetch("/api/history", { headers: authHeaders() });
                if (response.ok) {
                    const item = (await response.json()).data.find((entry) => Number(entry.ma_phien) === targetSessionId);
                    if (item) {
                        const speciesList = extractSessionSpeciesList(item);
                        stored = {
                            ma_phien: item.ma_phien,
                            action: urlParams.get("action") || "dss",
                            danh_sach_loai: speciesList,
                            danh_sach_ma_sau_hai: speciesList.map((sp) => Number(sp.ma_sau_hai)),
                            so_luong_theo_loai: Object.fromEntries(speciesList.map((sp) => [sp.ma_sau_hai, sp.so_luong])),
                            galleryImages: extractSessionImageUrls(item),
                            nhiet_do: item.nhiet_do,
                            do_am: item.do_am,
                            ket_qua_dss: item.ket_qua_dss,
                        };
                    }
                }
            }
            if (!stored || !Array.isArray(stored.danh_sach_ma_sau_hai) || !stored.danh_sach_ma_sau_hai.length) return;

            if (stored.nhiet_do != null && $("#knn-temperature")) {
                $("#knn-temperature").value = Number(stored.nhiet_do).toFixed(1);
            }
            if (stored.do_am != null && $("#knn-humidity")) {
                $("#knn-humidity").value = String(stored.do_am);
            }

            const totalIndividuals = Object.values(stored.so_luong_theo_loai || {}).reduce(
                (sum, count) => sum + Number(count || 0),
                0
            );
            activateFinalizedSession(
                {
                    ma_phien: stored.ma_phien,
                    danh_sach_loai: stored.danh_sach_loai,
                    danh_sach_ma_sau_hai: stored.danh_sach_ma_sau_hai.map((id) => Number(id)),
                    so_luong_theo_loai: stored.so_luong_theo_loai,
                    tong_so_luong_phat_hien: totalIndividuals || stored.danh_sach_loai.length,
                    galleryImages: stored.galleryImages || [],
                    isGuest: false,
                },
                { scrollToDss: true }
            );

            if (stored.ket_qua_dss && Array.isArray(stored.ket_qua_dss.top_3_phac_do)) {
                renderPairwiseAHP(stored.ket_qua_dss);
                renderKNN(stored.ket_qua_dss.knn || [], stored.ket_qua_dss);
            }
        } catch (error) {
            window.alert(`Không thể nạp lại phiên quét: ${error.message}`);
        }
    }

    // =========================================================================
    // 4. TỪ ĐIỂN 5 LOÀI SÂU HẠI (/dictionary)
    // =========================================================================

    const dictionaryState = { items: [] };

    function renderDictionary(items) {
        const grid = $("#dictionary-grid");
        const status = $("#dictionary-status");
        if (!grid || !status) return;
        if (!items.length) {
            grid.innerHTML = "";
            status.classList.remove("hidden");
            status.textContent = dictionaryState.items.length
                ? "Không tìm thấy loài sâu phù hợp."
                : "Cơ sở dữ liệu chưa có thông tin từ điển.";
            return;
        }
        status.classList.add("hidden");
        grid.innerHTML = items
            .map((item) => {
                const rawUrl = item.image_url || `/static/images/pests/${item.ma_lop_yolo}.jpg`;
                const imageUrl = safeHttpUrl(rawUrl) || (String(rawUrl).startsWith("/") ? rawUrl : "");
                const fallbackHtml = `<div class=&quot;flex h-full flex-col items-center justify-center bg-gradient-to-br from-emerald-100 via-teal-50 to-slate-100 text-emerald-700&quot;><span class=&quot;material-symbols-outlined text-4xl&quot;>pest_control</span><span class=&quot;mt-2 text-xs font-semibold&quot;>${escapeHtml(item.ten_tieng_viet)}</span></div>`;
                const image = imageUrl
                    ? `<img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(item.ten_tieng_viet)}" class="h-full w-full object-cover" loading="lazy" onerror="this.parentElement.innerHTML='${fallbackHtml}'">`
                    : `<div class="flex h-full flex-col items-center justify-center bg-gradient-to-br from-emerald-100 via-teal-50 to-slate-100 text-emerald-700"><span class="material-symbols-outlined text-4xl">pest_control</span><span class="mt-2 text-xs font-semibold">Đang cập nhật ảnh thực tế</span></div>`;
                const description = [item.dac_diem_hinh_thai, item.cach_thuc_gay_hai].filter(Boolean).join(" ");
                return `<article class="group flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition duration-200 hover:-translate-y-1 hover:shadow-lg">
                    <div class="relative aspect-video overflow-hidden bg-slate-100">${image}<span class="absolute right-3 top-3 rounded-full bg-slate-900/75 px-2.5 py-1 font-mono text-[11px] font-semibold text-white">${escapeHtml(item.ma_lop_yolo || "-")}</span></div>
                    <div class="flex flex-1 flex-col p-5">
                        <div>
                            <h2 class="text-xl font-bold text-slate-900">${escapeHtml(item.ten_tieng_viet || "Chưa cập nhật")}</h2>
                            <p class="mt-1 text-xs italic text-slate-500">${escapeHtml(item.ten_khoa_hoc || "Chưa cập nhật tên khoa học")}</p>
                        </div>
                        <p class="mt-4 line-clamp-2 min-h-[3rem] text-sm leading-6 text-slate-600">${escapeHtml(description || "Chưa có mô tả trong cơ sở dữ liệu.")}</p>
                        <button type="button" class="mt-auto pt-5 text-left text-sm font-bold text-primary transition hover:text-primary-dark" onclick="window.openDictionaryDetail(${Number(item.ma_sau_hai)})">📖 Xem chi tiết &amp; Phác đồ ➔</button>
                    </div>
                </article>`;
            })
            .join("");
    }

    async function loadDictionary() {
        const status = $("#dictionary-status");
        if (!status) return;
        try {
            const response = await fetch("/api/dictionary");
            if (!response.ok) throw new Error(await readError(response));
            const payload = await response.json();
            const validCodes = new Set(Object.keys(SPECIES_BY_YOLO));
            dictionaryState.items = (payload.data || []).filter((item) => validCodes.has(item.ma_lop_yolo));
            renderDictionary(dictionaryState.items);
        } catch (error) {
            status.classList.remove("hidden");
            status.className = "mt-8 rounded-2xl border border-red-200 bg-red-50 px-6 py-12 text-center text-sm text-red-700";
            status.textContent = `Không thể tải từ điển: ${error.message}`;
        }
    }

    window.openDictionaryDetail = function (id) {
        const item = dictionaryState.items.find((entry) => Number(entry.ma_sau_hai) === Number(id));
        if (!item) return;
        const modal = $("#dictionary-detail-modal");
        const title = $("#dictionary-detail-title");
        const content = $("#dictionary-detail-content");
        if (!modal || !title || !content) return;
        title.textContent = item.ten_tieng_viet || "Chi tiết phác đồ";
        const rawUrl = item.image_url || `/static/images/pests/${item.ma_lop_yolo}.jpg`;
        const imageUrls = (Array.isArray(item.image_urls) && item.image_urls.length ? item.image_urls : [rawUrl])
            .map((value) => safeHttpUrl(value) || (String(value || "").startsWith("/") ? value : ""))
            .filter(Boolean);
        const image = imageUrls.length
            ? `<div class="grid gap-3">${imageUrls.map((url) => `<img src="${escapeHtml(url)}" alt="${escapeHtml(item.ten_tieng_viet)}" class="aspect-video w-full rounded-xl object-cover" loading="lazy">`).join("")}</div>`
            : `<div class="flex h-full flex-col items-center justify-center bg-gradient-to-br from-emerald-100 via-teal-50 to-slate-100 text-emerald-700"><span class="material-symbols-outlined text-5xl">eco</span><span class="mt-2 text-xs font-semibold">Đang cập nhật ảnh thực tế</span></div>`;
        const solutions = (item.giai_phap_ipm || []).length
            ? item.giai_phap_ipm
                  .map(
                      (solution) =>
                          `<section class="rounded-xl bg-emerald-50 p-4"><h3 class="font-bold text-emerald-900">${escapeHtml(solution.ten_giai_phap)}</h3><p class="mt-2">${escapeHtml(solution.mo_ta || "Chưa có mô tả trong cơ sở dữ liệu.")}</p></section>`
                  )
                  .join("")
            : "<p>Chưa có giải pháp IPM liên kết trong cơ sở dữ liệu.</p>";
        content.innerHTML = `<div class="relative aspect-video overflow-hidden rounded-xl">${image}</div>
            <p class="mt-3 text-xs italic text-slate-500">${escapeHtml(item.ten_khoa_hoc || "Chưa cập nhật tên khoa học")} · <span class="font-mono">${escapeHtml(item.ma_lop_yolo || "-")}</span></p>
            <section class="mt-4 space-y-3"><div><h3 class="font-bold text-slate-800">Đặc điểm hình thái</h3><p class="mt-1">${escapeHtml(item.dac_diem_hinh_thai || "Chưa có dữ liệu.")}</p></div><div><h3 class="font-bold text-slate-800">Cách thức gây hại</h3><p class="mt-1">${escapeHtml(item.cach_thuc_gay_hai || "Chưa có dữ liệu.")}</p></div></section>
            <section class="mt-5"><h3 class="mb-3 flex items-center gap-2 font-bold text-emerald-800">🛡️ Phác đồ IPM ưu tiên</h3><div class="space-y-3">${solutions}</div></section>`;
        modal.classList.remove("hidden");
        modal.classList.add("flex");
    };

    function closeDictionaryDetail() {
        const modal = $("#dictionary-detail-modal");
        modal?.classList.add("hidden");
        modal?.classList.remove("flex");
    }

    // =========================================================================
    // 5. CHATBOT STRICT RAG STREAMING + MARKDOWN RENDERING AN TOÀN
    // =========================================================================

    function scrollChat(smooth = true) {
        const container = $("#chat-messages-container");
        if (container) {
            container.scrollTo({ top: container.scrollHeight, behavior: smooth ? "smooth" : "auto" });
        }
    }

    function appendMessage(text, role) {
        const container = $("#chat-messages-container");
        if (!container) return null;
        const bubble = document.createElement("div");
        if (role === "user") {
            bubble.className = "ml-auto max-w-[90%] rounded-2xl rounded-tr-sm bg-primary px-3 py-2 text-sm text-white";
            bubble.textContent = text;
        } else {
            bubble.className = "markdown-body max-w-[90%] rounded-2xl rounded-tl-sm bg-emerald-100 px-3.5 py-2.5 text-sm leading-6 text-slate-800";
            bubble.innerHTML = renderSafeMarkdown(text);
        }
        container.appendChild(bubble);
        scrollChat(false);
        return bubble;
    }

    async function readSSE(response, bubble) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let rawMarkdown = "";
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const events = buffer.split("\n\n");
            buffer = events.pop() || "";
            for (const event of events) {
                const line = event.split("\n").find((item) => item.startsWith("data: "));
                if (!line) continue;
                const raw = line.slice(6);
                if (raw === "[DONE]") continue;
                const data = JSON.parse(raw);
                if (data.type === "thought" && !rawMarkdown) {
                    const thoughtText = escapeHtml(data.content || "Đang truy vấn dữ liệu và tạo câu trả lời...");
                    bubble.innerHTML = `<span class="inline-flex items-center gap-1.5 italic text-slate-500 animate-pulse">${thoughtText}</span>`;
                    $("#chat-messages-container").scrollTop = $("#chat-messages-container").scrollHeight;
                }
                if (data.type === "delta") {
                    rawMarkdown += data.text || "";
                    bubble.innerHTML = renderSafeMarkdown(rawMarkdown);
                    $("#chat-messages-container").scrollTop = $("#chat-messages-container").scrollHeight;
                }
                if (data.type === "error") throw new Error(data.content || "Chatbot gặp lỗi.");
            }
        }
        if (rawMarkdown.trim()) {
            const disclaimer = document.createElement("p");
            disclaimer.className = "mt-2.5 border-t border-emerald-200/80 pt-1.5 text-[11px] italic leading-4 text-slate-500";
            disclaimer.textContent = "⚠️ Lưu ý: Phản hồi được tạo bởi mô hình AI nên có thể phát sinh sai sót. Vui lòng chỉ sử dụng mang tính tham khảo và kiểm chứng thực tế trước khi áp dụng.";
            bubble.appendChild(disclaimer);
            $("#chat-messages-container").scrollTop = $("#chat-messages-container").scrollHeight;
        }
    }

    async function sendChat(event) {
        event.preventDefault();
        const input = $("#chat-input");
        const question = input.value.trim();
        if (!question) return;
        input.value = "";
        appendMessage(question, "user");
        const botBubble = appendMessage("", "bot");
        botBubble.innerHTML = `<span class="inline-flex items-center gap-1.5 italic text-slate-500 animate-pulse">Đang truy vấn dữ liệu và tạo câu trả lời...</span>`;
        $("#chat-status").classList.remove("hidden");
        try {
            let userId = 1;
            try {
                const savedUser = JSON.parse(localStorage.getItem("auth_user") || "null");
                if (savedUser?.ma_nguoi_dung) userId = Number(savedUser.ma_nguoi_dung);
            } catch {
                userId = 1;
            }
            if (!state.chatThreadId) {
                const threadResponse = await fetch("/api/chat/threads", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ ma_nguoi_dung: userId, ten_luong: "Luồng chat dashboard" }),
                });
                if (!threadResponse.ok) throw new Error(await readError(threadResponse));
                state.chatThreadId = (await threadResponse.json()).data.ma_luong;
            }
            const activeSessionId = state.finalizedSession?.ma_phien ?? state.analysis?.ma_phien ?? null;
            const response = await fetch("/api/chat", {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
                body: JSON.stringify({
                    ma_luong: state.chatThreadId,
                    ma_phien_context: activeSessionId,
                    noi_dung: question,
                }),
            });
            if (!response.ok) throw new Error(await readError(response));
            if (!response.body) throw new Error("Backend không trả về luồng streaming.");
            await readSSE(response, botBubble);
        } catch (error) {
            botBubble.textContent = `Lỗi: ${error.message}`;
        } finally {
            $("#chat-status").classList.add("hidden");
        }
    }

    function toggleModal(id, open) {
        const modal = $(`#${id}`);
        modal?.classList.toggle("hidden", !open);
        modal?.classList.toggle("flex", open);
    }

    function toggleChat(open) {
        const panel = $("#chat-panel");
        const launcher = $("#chat-launcher");
        if (!panel || !launcher) return;
        panel.classList.toggle("hidden", !open);
        panel.classList.toggle("flex", open);
        launcher.classList.toggle("hidden", open);
        launcher.classList.toggle("flex", !open);
    }

    // =========================================================================
    // 6. ĐĂNG KÝ SERVICE WORKER NETWORK-ONLY & NÚT CÀI ĐẶT PWA
    // =========================================================================

    function isStandalonePWA() {
        return (
            window.matchMedia("(display-mode: standalone)").matches ||
            window.navigator.standalone === true
        );
    }

    function isIOSDevice() {
        return (
            /iPad|iPhone|iPod/.test(navigator.userAgent) ||
            (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
        );
    }

    function isMobileDevice() {
        return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    }

    function openPWAInstallModal() {
        const modal = $("#pwa-install-modal");
        const steps = $("#pwa-install-steps");
        if (!modal || !steps) return;

        if (isIOSDevice()) {
            steps.innerHTML = `
                <p><strong>1.</strong> Chạm vào nút <strong>Chia sẻ</strong> (biểu tượng <strong>↑</strong> trên thanh địa chỉ trình duyệt).</p>
                <p><strong>2.</strong> Kéo xuống và chọn <strong>Thêm vào Màn hình chính</strong> (<em>Add to Home Screen</em>).</p>
                <p><strong>3.</strong> Bấm <strong>Thêm</strong> (<em>Add</em>) ở góc trên bên phải để cài đặt AgroScan AI.</p>
            `;
        } else {
            steps.innerHTML = `
                <p><strong>1.</strong> Chạm vào biểu tượng <strong>Menu (⋮)</strong> ở góc trên bên phải trình duyệt.</p>
                <p><strong>2.</strong> Chọn <strong>Cài đặt ứng dụng</strong> (<em>Install app</em>) hoặc <strong>Thêm vào màn hình chính</strong> (<em>Add to Home screen</em>).</p>
                <p><strong>3.</strong> Xác nhận <strong>Cài đặt</strong> để mở AgroScan AI như ứng dụng độc lập.</p>
            `;
        }

        modal.classList.remove("hidden");
        modal.classList.add("flex");
    }

    function closePWAInstallModal() {
        const modal = $("#pwa-install-modal");
        if (!modal) return;
        modal.classList.add("hidden");
        modal.classList.remove("flex");
    }

    function showInstallButton(installBtn) {
        if (!installBtn || isStandalonePWA()) return;
        installBtn.classList.remove("hidden");
        installBtn.classList.add("inline-flex");
    }

    function hideInstallButton(installBtn) {
        if (!installBtn) return;
        installBtn.classList.add("hidden");
        installBtn.classList.remove("inline-flex");
    }

    function initializePWA() {
        if ("serviceWorker" in navigator) {
            navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
        }
        const installBtn = $("#pwa-install-button");
        const modal = $("#pwa-install-modal");

        $("#pwa-install-modal-close")?.addEventListener("click", closePWAInstallModal);
        $("#pwa-install-modal-x")?.addEventListener("click", closePWAInstallModal);
        modal?.addEventListener("click", (event) => {
            if (event.target === modal) closePWAInstallModal();
        });

        // Trên iOS (Safari/Chrome iOS) và một số trình duyệt di động, sự kiện
        // beforeinstallprompt không được phát — vẫn hiển thị nút để hướng dẫn cài PWA.
        if (!isStandalonePWA() && (isIOSDevice() || isMobileDevice())) {
            showInstallButton(installBtn);
        }

        window.addEventListener("beforeinstallprompt", (event) => {
            event.preventDefault();
            state.deferredInstallPrompt = event;
            showInstallButton(installBtn);
        });

        installBtn?.addEventListener("click", async () => {
            if (state.deferredInstallPrompt) {
                state.deferredInstallPrompt.prompt();
                const choice = await state.deferredInstallPrompt.userChoice.catch(() => null);
                state.deferredInstallPrompt = null;
                if (choice?.outcome === "accepted") {
                    hideInstallButton(installBtn);
                }
                return;
            }
            openPWAInstallModal();
        });

        window.addEventListener("appinstalled", () => {
            state.deferredInstallPrompt = null;
            hideInstallButton(installBtn);
            closePWAInstallModal();
        });
    }

    document.addEventListener("DOMContentLoaded", () => {
        initializePWA();

        const savedUser = localStorage.getItem("auth_user");
        if (localStorage.getItem("auth_token") && savedUser) {
            try {
                renderAuthenticatedUser(JSON.parse(savedUser));
                refreshAuthenticatedUser();
            } catch {
                clearAuthenticatedUser();
            }
        }
        $("#logout-button")?.addEventListener("click", clearAuthenticatedUser);
        const isAuthenticated = Boolean(localStorage.getItem("auth_token"));
        if (!isAuthenticated && sessionStorage.getItem("guest_mode") !== "true") {
            showWelcomeModal(true);
        }
        $("#guest-mode-button")?.addEventListener("click", () => {
            sessionStorage.setItem("guest_mode", "true");
            showWelcomeModal(false);
        });
        $("#member-login-button")?.addEventListener("click", () => {
            showMemberGate(false);
            showWelcomeModal(true);
        });
        $("#member-gate-close-button")?.addEventListener("click", () => showMemberGate(false));
        document.querySelectorAll('a[href="/history"]').forEach((link) => {
            link.addEventListener("click", (event) => {
                if (!localStorage.getItem("auth_token")) {
                    event.preventDefault();
                    showMemberGate(true);
                }
            });
        });

        async function refreshAuthenticatedUser() {
            const token = localStorage.getItem("auth_token");
            if (!token) return;
            try {
                const response = await fetch("/api/auth/me", {
                    headers: { Authorization: `Bearer ${token}` },
                });
                if (!response.ok) {
                    if (response.status === 401) clearAuthenticatedUser();
                    return;
                }
                const payload = await response.json();
                if (payload?.data?.user) {
                    localStorage.setItem("auth_user", JSON.stringify(payload.data.user));
                    renderAuthenticatedUser(payload.data.user);
                }
            } catch (error) {
                console.warn("Không thể cập nhật hồ sơ người dùng từ máy chủ.", error);
            }
        }
        initializeWelcomeGoogleButton();

        if (window.location.pathname === "/history" || window.location.pathname === "/dictionary") {
            toggleChat(false);
        }

        const dropZone = $("#drop-zone");
        const fileInput = $("#file-input");
        const cameraInput = $("#camera-input");
        $("#select-files-button")?.addEventListener("click", (event) => {
            event.stopPropagation();
            fileInput?.click();
        });
        $("#camera-capture-button")?.addEventListener("click", (event) => {
            event.stopPropagation();
            cameraInput?.click();
        });
        dropZone?.addEventListener("click", () => fileInput?.click());
        fileInput?.addEventListener("change", () => {
            if (fileInput.files?.length) handleIncomingFiles(fileInput.files);
            fileInput.value = "";
        });
        cameraInput?.addEventListener("change", () => {
            if (cameraInput.files?.length) handleIncomingFiles(cameraInput.files);
            cameraInput.value = "";
        });
        dropZone?.addEventListener("dragover", (event) => {
            event.preventDefault();
            dropZone.classList.add("border-primary");
        });
        dropZone?.addEventListener("dragleave", () => dropZone.classList.remove("border-primary"));
        dropZone?.addEventListener("drop", (event) => {
            event.preventDefault();
            dropZone.classList.remove("border-primary");
            if (event.dataTransfer?.files?.length) handleIncomingFiles(event.dataTransfer.files);
        });

        $("#clear-batch-button")?.addEventListener("click", clearAllBatchItems);
        $("#finalize-session-button")?.addEventListener("click", finalizeBatchSession);
        $("#back-to-batch-button")?.addEventListener("click", () => {
            $("#result-panel")?.classList.add("hidden");
            $("#pairwise-ahp-panel")?.classList.add("hidden");
            $("#upload-panel")?.classList.remove("hidden");
            renderBatchQueue();
        });
        $("#reset-button")?.addEventListener("click", () => {
            clearAllBatchItems();
            window.location.href = "/";
        });

        const desktopMq = window.matchMedia("(min-width: 1024px)");
        desktopMq.addEventListener?.("change", syncSidebarResponsiveState);

        document.querySelectorAll("[data-ahp-tip]").forEach((btn) => {
            btn.addEventListener("click", (event) => {
                event.preventDefault();
                event.stopPropagation();
                const wrap = btn.closest(".ahp-tip-wrap");
                const wasOpen = wrap?.classList.contains("is-open");
                document.querySelectorAll(".ahp-tip-wrap.is-open").forEach((el) => el.classList.remove("is-open"));
                if (wrap && !wasOpen) {
                    wrap.classList.add("is-open");
                }
            });
        });
        document.addEventListener("click", (event) => {
            if (!event.target.closest?.(".ahp-tip-wrap")) {
                document.querySelectorAll(".ahp-tip-wrap.is-open").forEach((el) => el.classList.remove("is-open"));
            }
        });

        $("#chat-form")?.addEventListener("submit", sendChat);
        $("#chat-minimize-button")?.addEventListener("click", () => toggleChat(false));
        $("#chat-launcher")?.addEventListener("click", () => toggleChat(true));
        toggleChat(false);
        $("#dss-button")?.addEventListener("click", () => {
            const panel = $("#pairwise-ahp-panel");
            panel?.classList.remove("hidden");
            panel?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
        for (let index = 0; index < 6; index += 1) {
            $(`#ahp-slider-${index}`)?.addEventListener("input", () => updateAHPValue(index));
            updateAHPValue(index);
        }
        $("#pairwise-ahp-form")?.addEventListener("submit", runPairwiseAHP);
        $("#weather-edit-button")?.addEventListener("click", () => $("#weather-edit-fields")?.classList.toggle("hidden"));

        if (window.location.pathname === "/") {
            initializeWeather();
            restoreHistorySession();
        }
        if (window.location.pathname === "/history") {
            loadHistory();
            $("#history-detail-close")?.addEventListener("click", closeHistoryDetailModal);
            $("#history-detail-modal")?.addEventListener("click", (event) => {
                if (event.target.id === "history-detail-modal") closeHistoryDetailModal();
            });
        }
        if (window.location.pathname === "/dictionary") {
            loadDictionary();
            $("#dictionary-search")?.addEventListener("input", (event) => {
                const query = event.target.value.trim().toLowerCase();
                renderDictionary(
                    dictionaryState.items.filter((item) =>
                        [
                            item.ten_tieng_viet,
                            item.ten_khoa_hoc,
                            item.ma_lop_yolo,
                            ...(item.giai_phap_ipm || []).map((solution) => solution.ten_giai_phap),
                        ]
                            .filter(Boolean)
                            .join(" ")
                            .toLowerCase()
                            .includes(query)
                    )
                );
            });
            $("#dictionary-detail-close")?.addEventListener("click", closeDictionaryDetail);
            $("#dictionary-detail-modal")?.addEventListener("click", (event) => {
                if (event.target.id === "dictionary-detail-modal") closeDictionaryDetail();
            });
        }

        $("#history-search")?.addEventListener("input", filterHistoryRows);
        $("#history-reload-button")?.addEventListener("click", loadHistory);
        window.addEventListener("pageshow", loadHistory);
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") loadHistory();
        });
        document.querySelectorAll("[data-close-modal]").forEach((button) =>
            button.addEventListener("click", () => toggleModal(button.dataset.closeModal, false))
        );
    });
}());
