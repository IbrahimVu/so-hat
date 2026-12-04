# Đề xuất cải thiện trải nghiệm quản lý Sổ Hạt

Ngày: 04/12/2026
Trạng thái: Luồng UI/UX đã được chốt; xác thực được cập nhật theo yêu cầu ID/mật khẩu của người dùng
Mã nguồn tham chiếu: `a16f093`, nhánh `main`

## Mục tiêu

Một người dùng đăng nhập bằng ID/mật khẩu để mở sổ của mình, tìm lại hạt đã lưu và thêm một hạt mới mà không cần hiểu GitHub hay Cloudflare. Sổ cũ phải được gắn vào tài khoản khi mở lại link quản lý hoặc dùng mã còn nhớ trong trình duyệt. Thiết kế ưu tiên điện thoại và giữ phong cách sổ cà phê hiện tại: nền xanh xám nhạt, điểm nhấn đỏ rượu, ảnh túi hạt và chữ tiếng Việt dễ đọc.

## Hiện trạng trước thay đổi

- Trang gốc luôn hiển thị sổ chủ trang; sổ cá nhân nằm trong một mục điều hướng phụ.
- Quyền sửa sổ cộng đồng dựa vào link riêng, được nhớ trong trình duyệt. Thiết bị khác cần mở lại link này.
- Đầu sổ cá nhân hiện chứa cả link chỉnh sửa đầy đủ và thao tác xoá toàn bộ sổ, trước hồ sơ và danh sách hạt.
- Danh sách có lọc sơ chế, kiểu pha và sắp xếp giá; chưa có tìm kiếm, số kết quả hay thông báo khi bộ lọc không trả về hạt nào.
- Form thêm hạt hiển thị cùng lúc ảnh lớn, ngày, sơ chế, vùng trồng, độ rang, cách pha, hương vị, giá và các link.
- Form dạng bảng trượt chưa quản lý focus như một hộp thoại. Thoát form có thể làm mất nội dung đang nhập.
- Ban đầu mã Worker chưa có trong repo. Người dùng đã cung cấp mã ngày 04/12/2026; mã mới và hướng dẫn triển khai được lưu tại `worker/`.

## Ba hướng có thể thực hiện

| Hướng | Nội dung | Đánh đổi |
| --- | --- | --- |
| **A. Cải thiện luồng quản lý trên nền hiện tại — đề xuất** | Sổ của tôi, mở lại bằng link riêng, tìm kiếm, form gọn, chia sẻ và cài đặt rõ ràng | Cải thiện toàn bộ thao tác thường ngày; người dùng vẫn cần giữ link riêng để đổi thiết bị |
| B. Thay đổi hệ thống tài khoản | Đăng nhập và đồng bộ quyền quản lý giữa thiết bị | Cần bổ sung backend và phương án chuyển quyền cho sổ cũ |
| C. Chỉnh diện mạo | Đổi khoảng cách, kiểu chữ và bố cục thẻ hạt | Phạm vi nhỏ; luồng mở lại sổ và thao tác thêm hạt giữ nguyên |

Người dùng đã chốt luồng A và yêu cầu bổ sung tài khoản ID/mật khẩu từ hướng B. Triển khai đồng thời giao diện, xác thực và chuyển đổi sổ cũ. Đánh giá sao và công thức pha vẫn nằm ngoài phạm vi. Chi tiết xác thực và vận hành: `worker/README.md`.

## 1. Lối vào sổ cá nhân

- Mục **Sổ của tôi** đứng đầu điều hướng, bên cạnh **Cộng đồng** và **Sổ chủ trang**. Logo dẫn tới `#so-cua-toi`.
- Khi chưa đăng nhập, hiển thị **Đăng nhập** và **Tạo tài khoản**, dùng ID/mật khẩu. ID độc lập với tên hiển thị.
- Khi đăng nhập, hiển thị các sổ thuộc tài khoản. Một tài khoản có thể quản lý nhiều sổ, kể cả sổ cũ được gắn thêm.
- Link quản lý cũ `#u/<id>/k/<key>` và mã cũ còn nhớ trong trình duyệt đều bắt buộc chuyển đổi trước khi được sửa. Người dùng tạo tài khoản hoặc đăng nhập tài khoản hiện có để gắn sổ.
- Worker kiểm tra HMAC của link cũ với PEPPER đang chạy. Tạo tài khoản và gắn quyền sở hữu là một transaction D1; chuyển đổi không thay nội dung sổ hoặc ảnh trên GitHub.
- Link cũ hết quyền chỉnh sửa sau khi chuyển đổi. Giao diện và API đều kiểm tra quyền sở hữu bằng tài khoản; không chỉ ẩn nút sửa ở trình duyệt.
- Khi tạo tài khoản, cấp mã khôi phục một lần. Quên mật khẩu dùng ID và mã này để đặt lại mật khẩu, nhận mã mới và thu hồi các phiên cũ.
- Sổ hiển thị công khai; link xem giữ nguyên `#u/<id>`. Giữ trang gốc cho sổ chủ trang và các route cộng đồng/quản trị hiện có.

## 2. Màn hình quản lý sổ

Thứ tự nội dung:

1. Nhãn ngữ cảnh **Sổ của tôi** hoặc **Đang xem sổ của …**.
2. Ảnh đại diện, tên, giới thiệu và hành động chính **Thêm hạt**.
3. Hành động phụ **Sửa hồ sơ**, **Chia sẻ sổ**, **Cài đặt sổ** khi có quyền tương ứng.
4. Thống kê gọn: số hạt, số vùng trồng, giá trung bình/100g.
5. Tìm kiếm, bộ lọc, số kết quả và danh sách hạt.

Nút Thêm hạt luôn dễ tìm. Trên điện thoại, bổ sung thanh hành động ở dưới màn hình khi đang ở sổ có quyền sửa, chừa khoảng trống để không che thẻ hạt và tôn trọng vùng an toàn của thiết bị.

Thẻ hạt ưu tiên ảnh, tên và vùng trồng; giá/khối lượng nằm cùng một nhóm. Sơ chế, độ rang, hương vị và kiểu pha dùng nhãn có thứ bậc rõ ràng. Nhãn ngày đổi thành **Ngày ghi sổ**. Nút Sửa dễ thấy; Xoá cần bước xác nhận hiện tại và không đặt cạnh thao tác chính với cùng mức nổi bật.

Khi sổ trống, dùng hướng dẫn ngắn **Thêm loại hạt đầu tiên** và nút tương ứng. Sổ của người khác không xuất hiện thao tác chỉnh sửa khi trình duyệt không giữ link riêng của sổ đó.

## 3. Tìm kiếm và lọc

- Ô **Tìm tên hạt, vùng trồng, hương vị…** tìm trong tên, vùng trồng, sơ chế, hương vị và kiểu pha; không phân biệt chữ hoa/chữ thường hay dấu tiếng Việt.
- Tìm kiếm kết hợp với bộ lọc sơ chế, kiểu pha và sắp xếp giá đang có.
- Hiển thị **Đang hiển thị X / Y hạt**. Nút **Xoá bộ lọc** xoá từ khoá, sơ chế và kiểu pha, giữ lựa chọn sắp xếp.
- Nếu không có kết quả, hiển thị thông báo và hành động xoá bộ lọc; phân biệt trạng thái này với một sổ chưa có hạt.
- Gõ tìm kiếm không làm mất focus hoặc vị trí con trỏ. Chuyển sang sổ khác sẽ đặt lại từ khoá và bộ lọc.

## 4. Thêm và sửa hạt

Giữ bảng trượt trên máy tính; trên điện thoại dùng toàn màn hình với tiêu đề và thanh **Huỷ / Lưu hạt** luôn dễ tiếp cận.

| Nhóm | Trường | Mặc định |
| --- | --- | --- |
| Thông tin chính | Tên hạt, vùng trồng, ảnh tuỳ chọn, giá và khối lượng, ngày ghi sổ | Mở; tên hạt là thông tin cần người dùng nhập để lưu, ngày mặc định hôm nay |
| Đặc điểm hạt | Sơ chế, độ rang | Thu gọn khi thêm mới; mở khi sửa hạt có thông tin liên quan |
| Hương vị và cách pha | Chọn nhiều hương vị, chọn nhiều kiểu pha, nhập thêm giá trị riêng | Thu gọn khi thêm mới; mở khi sửa hạt có thông tin liên quan |
| Nơi mua và thông tin | Link mua, trạng thái hết hàng, link giới thiệu | Thu gọn khi thêm mới; mở khi sửa hạt có thông tin liên quan |

- Ảnh chọn bằng một vùng gọn; có nút dễ dùng bằng bàn phím, xem trước và bỏ ảnh.
- Trường trong nhóm thu gọn vẫn giữ giá trị khi lưu. Giữ đủ dữ liệu cũ và các lựa chọn tự nhập.
- Nếu có nội dung thay đổi, đóng bằng nút Huỷ, nền phủ hoặc Escape phải hỏi **Bỏ thay đổi?**. Cho phép **Tiếp tục chỉnh sửa** hoặc **Bỏ thay đổi**.
- Khi đang lưu, chặn gửi lặp và đóng form. Nếu lưu thất bại, giữ nguyên nội dung và cho thử lại.
- Hộp thoại có nhãn, focus đầu vào phù hợp, giới hạn Tab bên trong và trả focus về nút mở sau khi đóng. Nội dung phía sau không cuộn hoặc nhận focus trong lúc mở.

## 5. Chia sẻ và cài đặt sổ

- **Chia sẻ sổ** chỉ sao chép link xem công khai, không chứa thông tin đăng nhập hay mã cũ.
- **Cài đặt sổ** cho biết tài khoản quản lý, dẫn tới trang tài khoản và chứa thao tác xoá sổ.
- Trang tài khoản chứa đăng xuất và lối vào khôi phục mật khẩu bằng mã riêng.
- Không hiển thị link chỉnh sửa ở đầu sổ. Sau khi chuyển đổi thành công, xoá mã cũ khỏi vùng nhớ trình duyệt nếu trình duyệt cho phép.
- Nếu không thể nhớ phiên, vẫn dùng phiên trong bộ nhớ khi trang còn mở và giải thích rằng tải lại sẽ cần đăng nhập lại.
- Xoá sổ cần bước xác nhận nêu rõ không khôi phục được; máy chủ vẫn kiểm tra tài khoản là chủ sổ.
- Nếu sao chép tự động thất bại, hiển thị ô chọn được để người dùng sao chép thủ công.

## 6. Quy tắc hiển thị

- Nội dung chính tối thiểu 16px, nhãn thao tác thường dùng tối thiểu 14px; chữ nhỏ chỉ dành cho metadata phụ.
- Vùng chạm của thao tác chính tối thiểu 44px. Tránh dùng riêng biểu tượng cho hành động quan trọng.
- Bố cục không cuộn ngang ở chiều rộng 360px; danh sách hạt một cột khi không đủ chỗ cho hai thẻ dễ đọc.
- Giữ chế độ sáng/tối hiện tại, độ tương phản và trạng thái focus. Tôn trọng chế độ giảm chuyển động.
- Trạng thái tải và lỗi có nội dung rõ ràng, nút **Thử lại** phù hợp và thông báo hỗ trợ công nghệ đọc màn hình.

## 7. Triển khai và dữ liệu

- Chỉnh giao diện và hành vi phía trình duyệt trong cấu trúc HTML/CSS/JavaScript thuần của repo. Có thể tách phần CSS/JS dành cho luồng mới thành tệp riêng nếu giúp quản lý rõ hơn.
- Tiếp tục dùng `data.json`, `community/index.json`, `community/<id>/profile.json` và đường dẫn ảnh. Bổ sung API tài khoản và D1 riêng cho thông tin xác thực; không lưu mật khẩu hay tài khoản trong repo công khai.
- Giữ cơ chế phân quyền giữa chủ trang, chủ sổ cộng đồng và khách xem. Các thay đổi về điều hướng không cấp thêm quyền sửa.
- Tuỳ chọn hiển thị và trạng thái đã nhắc lưu link có thể lưu tại trình duyệt; không đưa token/link riêng vào tài liệu, ảnh chụp hay nhật ký kiểm thử.
- Bản xem thử dùng dữ liệu mẫu và giả lập API cho các thao tác ghi. Kiểm thử không tạo/sửa/xoá dữ liệu thật trên GitHub hoặc Worker.

## 8. Tiêu chí nghiệm thu

- Người mới tìm được Đăng nhập, Tạo tài khoản và hướng dẫn kết nối sổ cũ trong Sổ của tôi.
- Người có link riêng bắt buộc tạo tài khoản hoặc đăng nhập để gắn sổ, sau đó thêm/sửa hạt và chia sẻ đúng link công khai.
- Kiểm thử cả sổ cộng đồng và sổ chủ trang; khách xem không có nút chỉnh sửa.
- Tìm kiếm “ca phe” tìm được tên có dấu tương ứng; kết hợp bộ lọc và xoá bộ lọc hoạt động đúng.
- Thêm hạt tối giản, sửa hạt có đầy đủ trường và lưu khi các nhóm đang thu gọn không làm mất dữ liệu.
- Kiểm thử lưu thành công, lỗi mạng, gửi lặp và đóng form có thay đổi.
- Thiết bị mới đăng nhập bằng ID/mật khẩu. Link cũ chỉ dùng để gắn sổ chưa chuyển đổi; không thể dùng lại để nhận quyền hoặc đặt lại mật khẩu.
- Kiểm tra màn hình điện thoại 360/390px, máy tính, bàn phím và chế độ tối; không tràn ngang hoặc che thao tác lưu.
- Kiểm tra cú pháp JavaScript, JSON và các liên kết tài nguyên. Ghi rõ các kiểm thử dùng SQLite/GitHub giả lập và phần chưa được deploy lên Cloudflare thật.

## Tự rà soát thiết kế

- Phạm vi tập trung vào quản lý sổ cá nhân, có ranh giới rõ với xác thực tài khoản và backend.
- Điều hướng mới giữ ý nghĩa của trang gốc và các link hiện có.
- Phân biệt rõ link chia sẻ công khai với link riêng cấp quyền chỉnh sửa.
- Quy tắc nhóm thu gọn, kết quả tìm kiếm rỗng, dữ liệu chưa lưu và ghi nhớ thất bại đều có hành vi xác định.
