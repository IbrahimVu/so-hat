# Đề xuất cải thiện trải nghiệm quản lý Sổ Hạt

Ngày: 04/12/2026  
Trạng thái: Bản thiết kế để người dùng duyệt trước khi triển khai  
Mã nguồn tham chiếu: `a16f093`, nhánh `main`

## Mục tiêu

Một người dùng mở được sổ của mình, tìm lại hạt đã lưu và thêm một hạt mới mà không cần hiểu GitHub hay Cloudflare. Thiết kế ưu tiên điện thoại và giữ phong cách sổ cà phê hiện tại: nền xanh xám nhạt, điểm nhấn đỏ rượu, ảnh túi hạt và chữ tiếng Việt dễ đọc.

## Hiện trạng đã xác nhận trong mã nguồn

- Trang gốc luôn hiển thị sổ chủ trang; sổ cá nhân nằm trong một mục điều hướng phụ.
- Quyền sửa sổ cộng đồng dựa vào link riêng, được nhớ trong trình duyệt. Thiết bị khác cần mở lại link này.
- Đầu sổ cá nhân hiện chứa cả link chỉnh sửa đầy đủ và thao tác xoá toàn bộ sổ, trước hồ sơ và danh sách hạt.
- Danh sách có lọc sơ chế, kiểu pha và sắp xếp giá; chưa có tìm kiếm, số kết quả hay thông báo khi bộ lọc không trả về hạt nào.
- Form thêm hạt hiển thị cùng lúc ảnh lớn, ngày, sơ chế, vùng trồng, độ rang, cách pha, hương vị, giá và các link.
- Form dạng bảng trượt chưa quản lý focus như một hộp thoại. Thoát form có thể làm mất nội dung đang nhập.
- Mã Cloudflare Worker không có trong repo. Đợt này triển khai ở giao diện và giữ hợp đồng API/dữ liệu hiện có.

## Ba hướng có thể thực hiện

| Hướng | Nội dung | Đánh đổi |
| --- | --- | --- |
| **A. Cải thiện luồng quản lý trên nền hiện tại — đề xuất** | Sổ của tôi, mở lại bằng link riêng, tìm kiếm, form gọn, chia sẻ và cài đặt rõ ràng | Cải thiện toàn bộ thao tác thường ngày; người dùng vẫn cần giữ link riêng để đổi thiết bị |
| B. Thay đổi hệ thống tài khoản | Đăng nhập và đồng bộ quyền quản lý giữa thiết bị | Cần bổ sung backend và phương án chuyển quyền cho sổ cũ |
| C. Chỉnh diện mạo | Đổi khoảng cách, kiểu chữ và bố cục thẻ hạt | Phạm vi nhỏ; luồng mở lại sổ và thao tác thêm hạt giữ nguyên |

Chọn A cho đợt này. Đăng nhập tài khoản, đánh giá sao, công thức pha và thay đổi cấu trúc dữ liệu nằm ngoài phạm vi.

## 1. Lối vào sổ cá nhân

- Thêm mục **Sổ của tôi** ở vị trí đầu tiên trong điều hướng; các mục còn lại là **Cộng đồng** và **Sổ chủ trang**. Trên điện thoại, các mục vẫn luôn đọc được và dễ chạm.
- Mục Sổ của tôi dùng route `#so-cua-toi`. Nếu trình duyệt đã nhớ một sổ, mở sổ đó. Nếu nhớ nhiều sổ, hiển thị danh sách để chọn.
- Khi chưa nhớ sổ nào, hiển thị hai lựa chọn rõ ràng: **Tạo sổ của tôi** và **Tôi đã có link chỉnh sửa**.
- Mở lại sổ bằng cách dán link riêng vào một ô có nhãn, báo lỗi ngay tại ô nếu sai định dạng. Chỉ nhận link trỏ tới cùng website và chứa đúng mã sổ/link riêng theo định dạng hiện tại.
- Nói rõ: “Sổ hiển thị công khai. Link chỉnh sửa giúp bạn quản lý sổ trên thiết bị khác.” Không mô tả việc nhận đúng định dạng link là đã xác minh quyền sửa trên máy chủ.
- Giữ các link công khai `#u/<id>`, link chỉnh sửa `#u/<id>/k/<key>`, `#cong-dong`, `#tao-so`, `#quan-tri` và trang gốc đang dùng. Trang gốc tiếp tục mở sổ chủ trang; logo dẫn tới Sổ của tôi.
- Khi không có Worker, vẫn xem được các sổ; giải thích tính năng tạo/chỉnh sửa hiện chưa khả dụng.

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

- **Chia sẻ sổ** sao chép link xem công khai, không kèm mã chỉnh sửa.
- **Cài đặt sổ** gom thao tác lưu link chỉnh sửa và xoá sổ. Link riêng chỉ hiện trong khu vực này, có hướng dẫn rõ: “Ai có link này đều sửa được sổ của bạn.”
- Sau khi tạo sổ, hiển thị một lời nhắc lưu link riêng và hành động **Lưu link chỉnh sửa**; không đặt đường link dài ở đầu màn hình quản lý thường ngày.
- Nếu trình duyệt không cho ghi nhớ link riêng, thông báo ngay và giữ đường dẫn có mã cho tới khi người dùng có thể sao chép. Không báo đã ghi nhớ khi ghi localStorage thất bại.
- Xoá toàn bộ sổ cần bước xác nhận nêu rõ không thể khôi phục; chỉ thực hiện sau thao tác xác nhận của người dùng trong giao diện.
- Nếu sao chép tự động thất bại, hiển thị ô chọn được để người dùng sao chép thủ công.

## 6. Quy tắc hiển thị

- Nội dung chính tối thiểu 16px, nhãn thao tác thường dùng tối thiểu 14px; chữ nhỏ chỉ dành cho metadata phụ.
- Vùng chạm của thao tác chính tối thiểu 44px. Tránh dùng riêng biểu tượng cho hành động quan trọng.
- Bố cục không cuộn ngang ở chiều rộng 360px; danh sách hạt một cột khi không đủ chỗ cho hai thẻ dễ đọc.
- Giữ chế độ sáng/tối hiện tại, độ tương phản và trạng thái focus. Tôn trọng chế độ giảm chuyển động.
- Trạng thái tải và lỗi có nội dung rõ ràng, nút **Thử lại** phù hợp và thông báo hỗ trợ công nghệ đọc màn hình.

## 7. Triển khai và dữ liệu

- Chỉnh giao diện và hành vi phía trình duyệt trong cấu trúc HTML/CSS/JavaScript thuần của repo. Có thể tách phần CSS/JS dành cho luồng mới thành tệp riêng nếu giúp quản lý rõ hơn.
- Tiếp tục dùng `data.json`, `community/index.json`, `community/<id>/profile.json`, đường dẫn ảnh và API hiện tại.
- Giữ cơ chế phân quyền giữa chủ trang, chủ sổ cộng đồng và khách xem. Các thay đổi về điều hướng không cấp thêm quyền sửa.
- Tuỳ chọn hiển thị và trạng thái đã nhắc lưu link có thể lưu tại trình duyệt; không đưa token/link riêng vào tài liệu, ảnh chụp hay nhật ký kiểm thử.
- Bản xem thử dùng dữ liệu mẫu và giả lập API cho các thao tác ghi. Kiểm thử không tạo/sửa/xoá dữ liệu thật trên GitHub hoặc Worker.

## 8. Tiêu chí nghiệm thu

- Người mới tìm được cả Tạo sổ và Mở lại bằng link riêng trong Sổ của tôi.
- Người đã có link riêng mở lại sổ, thêm/sửa hạt và chia sẻ đúng link công khai.
- Kiểm thử cả sổ cộng đồng và sổ chủ trang; khách xem không có nút chỉnh sửa.
- Tìm kiếm “ca phe” tìm được tên có dấu tương ứng; kết hợp bộ lọc và xoá bộ lọc hoạt động đúng.
- Thêm hạt tối giản, sửa hạt có đầy đủ trường và lưu khi các nhóm đang thu gọn không làm mất dữ liệu.
- Kiểm thử lưu thành công, lỗi mạng, gửi lặp và đóng form có thay đổi.
- Link công khai không chứa mã chỉnh sửa; mở link sửa trên thiết bị mới vẫn hoạt động.
- Kiểm tra màn hình điện thoại 360/390px, máy tính, bàn phím và chế độ tối; không tràn ngang hoặc che thao tác lưu.
- Kiểm tra cú pháp JavaScript, JSON và các liên kết tài nguyên. Ghi rõ phần kiểm thử nào phải giả lập do chưa có mã Worker.

## Tự rà soát thiết kế

- Phạm vi tập trung vào quản lý sổ cá nhân, có ranh giới rõ với xác thực tài khoản và backend.
- Điều hướng mới giữ ý nghĩa của trang gốc và các link hiện có.
- Phân biệt rõ link chia sẻ công khai với link riêng cấp quyền chỉnh sửa.
- Quy tắc nhóm thu gọn, kết quả tìm kiếm rỗng, dữ liệu chưa lưu và ghi nhớ thất bại đều có hành vi xác định.
