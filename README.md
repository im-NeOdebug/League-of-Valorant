# LEAGUE OF VALORANT — RIFT: FIRST STRIKE

Trò chơi **5v5 FPS MOBA 3D** trên bản đồ **Summoner's Rift** với các Đặc vụ Valorant & Tướng Crossover (`Steve`, `Doom Slayer`, `Mario`, `Freddy Fazbear`, `Kirby`, `Miks`), **6 súng Valorant** cùng chế độ **5v5 Đấu với Máy**, **Phòng Tập**, và **Trận Tùy Chọn Trực Tuyến (WebSocket)**.

## Khởi chạy cục bộ
- **Chạy trên máy:** `python server.py` (hoặc mở `start_game.bat`) → truy cập `http://127.0.0.1:8080`.
- **Chia sẻ nhanh qua Tunnel:** chạy `start_public.bat` (`cloudflared tunnel --url http://127.0.0.1:8080`).

## Deploy 24/7 không cần mở máy (Render / Docker)
Dự án đã có sẵn `Dockerfile` và `render.yaml` (`server.py` chỉ dùng thư viện chuẩn Python 3, tự đọc biến môi trường `PORT`):
1. Đẩy repo lên GitHub.
2. Trên [Render](https://render.com), chọn **New + → Blueprint** (hoặc **Web Service**) và kết nối tới repo này.
3. Render sẽ tự build Docker và mở web 24/7. Mỗi lần `git push` lên nhánh `main`, server trên Render sẽ tự động cập nhật theo (`autoDeploy: true`).

## Tự động đồng bộ GitHub
- Chạy `start_auto_sync.bat` để tự động `git add -A`, `git commit`, và `git push origin main` mỗi khi có thay đổi trong thư mục dự án.

## Điều khiển cơ bản
- `W A S D` + `Space`: Di chuyển & Nhảy
- `Chuột trái` / `Chuột phải`: Bắn / Cận chiến / ADS
- `C / Q / E / X`: 4 kỹ năng (`Ctrl + phím` để cộng điểm)
- `F / G`: Phép bổ trợ · `R`: Nạp đạn · `P`: Cửa hàng · `B`: Biến về · `T`: Cắm Mắt · `Z` / click Minimap: Ping · `Tab`: Bảng điểm · `Enter`: Chat
