# LEAGUE OF VALORANT

Trò chơi **5v5 FPS MOBA** trên bản đồ **Summoner's Rift 3D** chuẩn hướng Bắc-Nam Liên Minh Huyền Thoại với **29 Đặc vụ Valorant + 5 Tướng Crossover** (Steve, Doom Slayer, Mario, Freddy Fazbear, Kirby), **6 súng Valorant** cân bằng cùng chế độ **Đấu 5v5 với Máy**, **Phòng Tập** và **Online Multiplayer (WebSocket)**.

## Khởi chạy
- **Chạy cục bộ / LAN:** `python server.py` → mở `http://127.0.0.1:8080`.
- **Chơi Online công khai (HTTPS/WSS):** `cloudflared tunnel --url http://127.0.0.1:8080` hoặc `start_public.bat`.
- **Dự án Unreal Engine 5.8 Native C++:** `../LOV_Unreal5/LOVUnreal5.uproject` (chạy `Install_VS2022_BuildTools_UE5.bat` để cài MSVC 14.44 + Windows 11 SDK và biên dịch bản UE 5.8 native; map UE 5.8 đã dựng sẵn tại `../ue5_builder/Content/LOV/Maps/LOV_Rift_ExactLoL.umap`).

## Luật trận đấu & Cân bằng mới nhất
- **Lính & Quái rừng thường:** Xuất hiện sau **15 giây** (`00:15`).
- **Rồng Nguyên Tố:** Xuất hiện sau **phút thứ 3** (`03:00`), hồi sinh sau **3 phút** khi bị ăn; tăng **+2% mọi chỉ số** mỗi Rồng cho cả đội (**tối đa 3 Rồng = +6%**); khi có đội đạt đủ **3 Rồng**, Rồng **ngừng xuất hiện vĩnh viễn**.
- **Baron Nashor:** Xuất hiện sau **phút thứ 15** (`15:00`); cường hóa lính của đội ăn trong **2 phút** (**+20% chỉ số cơ bản**, di chuyển nhanh hơn, to hơn).
- **Súng & Trụ:** Tầm gây sát thương tối đa của súng trường bằng **1.3× tầm trụ (`16.64m`)**; trụ là **bức tường đặc không thể đi xuyên qua**, bắn **Cầu Lửa 3D** và **chỉ nhận sát thương từ đòn đánh thường (gồm đạn súng/lính) khi tướng đứng trong tầm trụ (`12.8m`)**.
- **Cân bằng Tướng:** Tướng cận chiến (`Steve`, `Mario`, `Freddy`) tăng **+100% Máu cơ bản**; kỹ năng scale theo **AP** được tăng mạnh để cân bằng với súng.

## Điều khiển
- `W A S D` + `Space`: Di chuyển & Nhảy · `Chuột trái` / `Chuột phải`: Bắn / Cận chiến / ADS
- `C / Q / E / X`: 4 kỹ năng (`Ctrl + phím` cộng điểm) · `F / G`: Phép bổ trợ · `R`: Nạp đạn · `P`: Cửa hàng · `B`: Biến về · `T`: Cắm Mắt · `Z` / click Minimap: Ping · `Tab`: Bảng điểm · `Enter`: Chat
