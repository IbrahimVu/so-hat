# Đăng nhập Sổ Hạt và chuyển đổi sổ cũ

Bản này thay Worker dùng link sửa bằng tài khoản ID/mật khẩu. Mã có thể dán nguyên tệp `worker.mjs` vào trình sửa mã của Worker hiện tại, hoặc triển khai bằng Wrangler. **Cần tạo D1, binding `DB` và bật `nodejs_compat` trước khi triển khai.**

## Hành vi

- Tạo tài khoản: ID 3–30 ký tự (`a-z`, số, `.`, `_`, `-`), mật khẩu 10–128 ký tự. ID không phân biệt hoa/thường và độc lập với tên hiển thị trên sổ.
- Tạo sổ mới cần đăng nhập. Một tài khoản có thể sở hữu nhiều sổ.
- Link quản lý cũ hoặc mã được nhớ trong trình duyệt mở màn hình chuyển đổi bắt buộc. Người dùng tạo tài khoản hoặc đăng nhập tài khoản hiện có để gắn sổ vào đó.
- Chuyển đổi xác thực chính xác HMAC-SHA256 của mã cũ với `PEPPER` hiện tại, rồi ghi quyền sở hữu vào D1. Không ghi lại hồ sơ hay ảnh khi chuyển đổi nên giữ nguyên nội dung, ID và link công khai.
- Chỉ `/auth/legacy` và `/auth/claim` nhận mã cũ. Mọi thao tác tạo/sửa/xoá sổ phải có phiên tài khoản và đúng chủ sở hữu. Sổ đã chuyển đổi không thể được nhận lại bằng link cũ, kể cả để đặt lại mật khẩu.
- Tài khoản nhận mã khôi phục khi đăng ký. Mã này đặt lại mật khẩu, thu hồi các phiên cũ và cấp mã khôi phục mới. Không cần cấu hình dịch vụ email. Chưa có khôi phục tự động nếu mất cả mật khẩu lẫn mã khôi phục; chủ trang cần xác minh riêng trước khi hỗ trợ.
- Đăng nhập chủ trang bằng token GitHub là luồng quản trị riêng, tiếp tục quản lý sổ chính và kiểm duyệt cộng đồng.

## Lưu trữ và bảo vệ

- D1 riêng: bảng `users`, `ownership`, `sessions`, `auth_limits`. Không đưa các bảng này vào GitHub, Pages hoặc file JSON công khai.
- Mật khẩu: scrypt `N=16384, r=8, p=5`, salt ngẫu nhiên riêng, đầu vào HMAC với `PEPPER`. Mã khôi phục và token phiên chỉ lưu dạng HMAC trong D1.
- Phiên có thời hạn 12 giờ; phía trình duyệt dùng `sessionStorage`, tồn tại khi tải lại cùng thẻ và thường kết thúc khi đóng thẻ. Không dùng cookie bên thứ ba giữa GitHub Pages và `workers.dev`. Người dùng có thể dùng trình quản lý mật khẩu của trình duyệt.
- API kiểm tra Origin, giới hạn thử đăng nhập/đăng ký/khôi phục, chặn dữ liệu vượt kích thước và không cache thông tin tài khoản.
- Scrypt là phép băm có chi phí CPU chủ đích. Trước khi mở production, kiểm tra CPU trong Workers Logs khi đăng ký/đăng nhập; Miniflare không kiểm chứng quota của tài khoản Cloudflare. Workers Free giới hạn 10ms CPU/request, nên cần kiểm tra ngân sách CPU của gói đang dùng và xử lý giới hạn nếu gặp `1102`; không hạ độ mạnh phép băm để né quota. Xem [giới hạn CPU chính thức](https://developers.cloudflare.com/workers/platform/limits/#cpu-time).
- Đăng ký kèm nhận sổ là một D1 batch transaction. Ràng buộc duy nhất trên `profile_id` chặn hai tài khoản cùng nhận sổ.
- Token, mật khẩu và mã khôi phục không xuất hiện trong URL, GitHub commit hoặc nhật ký ứng dụng. Link cũ chỉ còn là bước chuyển đổi và được bỏ khỏi trình duyệt khi thành công.

## Triển khai bằng Cloudflare Dashboard

1. Tạo một **D1 database** riêng, ví dụ `so-hat-auth`.
2. Chạy toàn bộ nội dung [schema.sql](schema.sql) trong console của database. Lưu bản sao lưu D1 theo chính sách vận hành của bạn.
3. Trong Worker **so-hat-api**, thêm D1 binding tên chính xác **DB**, trỏ tới database vừa tạo.
4. Bật compatibility flag **nodejs_compat**, với compatibility date từ `2026-12-01` trở lên. Scrypt dùng API `node:crypto`.
5. Giữ nguyên các biến và secret hiện có:
   - **PEPPER: giữ nguyên secret đang chạy.** Thay secret này sẽ làm link cũ, mật khẩu và phiên đang có không xác thực được.
   - `GITHUB_TOKEN`, `REPO=ibrahimvu/so-hat`, `BRANCH=main`.
   - `ALLOWED_ORIGIN=https://ibrahimvu.github.io`. Nếu có tên miền riêng, thêm origin chính xác, phân cách bằng dấu phẩy.
   - `TURNSTILE_SECRET` nếu đang dùng; site key tương ứng nằm trong `config.json`.
6. Thay mã Worker bằng toàn bộ nội dung [worker.mjs](worker.mjs), lưu và deploy vào Worker hiện tại.
7. Kiểm tra URL gốc: `version` phải là `2026-12-04-accounts`, `vars.DB=true` và `ok=true`. Nếu `DB=true` nhưng chưa tạo bảng, thao tác tài khoản vẫn không hoạt động; cần hoàn tất bước 2.
8. Sau khi Worker đã sẵn sàng, đưa frontend mới lên GitHub Pages: `index.html`, `account.js`, `account.css`, `journal.css` cùng dữ liệu và ảnh hiện có.

Triển khai Worker trước frontend. Frontend cũ không thể tiếp tục dùng mã link để ghi sau khi Worker đổi; frontend mới cần Worker mới để đăng nhập. Thực hiện hai bước trong cùng một đợt cập nhật ngắn. Các trang đọc công khai vẫn dùng dữ liệu hiện tại.

Không triển khai một Worker xác thực song song rồi để API cũ tiếp tục nhận `X-Edit-Key`; đường cũ sẽ bỏ qua cơ chế chuyển đổi bắt buộc.

## Triển khai bằng Wrangler

Từ thư mục `worker`, đăng nhập Cloudflare và tạo D1:

```sh
npx wrangler login
npx wrangler d1 create so-hat-auth
```

Thêm nguyên khối `d1_databases` do lệnh tạo database trả về vào `wrangler.jsonc`, với binding `DB`. Sau đó:

```sh
npx wrangler d1 execute so-hat-auth --remote --file=schema.sql
npx wrangler deploy
```

Giữ các secret đã cấu hình trên Worker hiện tại. Nếu triển khai sang môi trường thử mới, cấu hình secret riêng bằng `npx wrangler secret put GITHUB_TOKEN` và `npx wrangler secret put PEPPER`; không đặt giá trị secret vào tệp cấu hình.

## Kiểm tra trước khi mở cho mọi người

1. Dùng một sổ thử và link quản lý hợp lệ: phải gặp form tạo tài khoản, chưa có nút sửa hạt.
2. Hoàn tất chuyển đổi, cất mã khôi phục; so sánh hạt, ảnh và link công khai trước/sau.
3. Mở trình duyệt khác, vào `#so-cua-toi`, đăng nhập bằng ID/mật khẩu và sửa một hạt thử.
4. Mở lại link quản lý cũ khi đăng xuất: chỉ được hướng dẫn đăng nhập, không thể gắn sang tài khoản khác.
5. Dùng tài khoản khác gọi PUT/DELETE của sổ thử: phải bị từ chối.
6. Kiểm tra mã khôi phục, mật khẩu mới và việc các phiên cũ bị đăng xuất.
7. Kiểm tra quyền quản trị chủ trang, tạo sổ mới, tải ảnh và các origin được phép.

## Kiểm thử tại máy phát triển

Yêu cầu Node 24+ (SQLite tích hợp) và Chromium/Playwright:

```sh
npm ci
npm test
npm run test:runtime
npx playwright install chromium
npm run test:browser
```

`SOHAT_CHROMIUM` có thể chỉ đường dẫn Chromium đã cài. Trên máy Linux có `/usr/bin/chromium`, kiểm thử dùng bản đó. Kiểm thử trình duyệt tự khởi động một máy chủ mẫu tại cổng 3177; toàn bộ GitHub/Worker bên ngoài bị thay bằng bộ giả lập trong bộ nhớ.

Để xem giao diện bằng dữ liệu mẫu:

```sh
npm run preview:demo
```

Máy chủ mẫu phục vụ cổng 3000. Tài khoản và sổ chỉ sống trong bộ nhớ của tiến trình; khởi động lại sẽ xoá dữ liệu mẫu. Không đưa máy chủ kiểm thử này vào triển khai production.

Tham khảo nền tảng: [Node crypto trong Workers](https://developers.cloudflare.com/workers/runtime-apis/nodejs/crypto/), [D1 batch transactions](https://developers.cloudflare.com/d1/worker-api/d1-database/).

## Worker production đã triển khai

Ngày 10/12/2026 đã triển khai `worker.mjs` vào Worker `so-hat-api`, giữ nguyên các secret hiện có, bật `nodejs_compat` và gắn D1 `so-hat-auth` vào `DB`. `wrangler.jsonc` đã chứa binding database thực tế. Kiểm tra trực tiếp đạt cho đăng ký, đăng nhập, khôi phục mật khẩu, thu hồi phiên và quyền sở hữu; tài khoản kiểm thử được dọn, không tạo hoặc sửa sổ công khai.
