/**
 * Structured extraction result for a Shopee shipping label (A6/A7 thermal invoice).
 */

export interface ShopeeInvoiceProduct {
  ten_san_pham: string;
  so_luong: number;
}

/**
 * Đối tác giao hàng chuẩn hoá (nhận diện từ logo / tên trên nhãn).
 * SPX = Shopee Express; GHN = Giao Hàng Nhanh; Viettel Post; VN Post = Bưu điện Việt Nam.
 */
export type VanChuyenLoai =
  | 'SPX_SHOPEE'
  | 'GHN'
  | 'VIETTEL_POST'
  | 'VN_POST'
  | 'KHAC';

export interface ShopeeInvoice {
  ma_van_don: string | null;
  /** Mã đơn hàng Shopee — đọc ký tự chính xác (dễ nhầm 0/O, 5/S, 2/Z). */
  ma_don_hang: string | null;
  /** Ngày đặt hàng như trên nhãn (giữ format in sẵn hoặc ISO nếu rõ). */
  ngay_dat_hang: string | null;
  nguoi_nhan: {
    ten: string | null;
    dia_chi: string | null;
  };
  van_chuyen: {
    /** Tên / logo đối tác như trên nhãn (vd: SPX Express, GHN, Viettel Post…). */
    ten_tren_nhan: string | null;
    loai: VanChuyenLoai | null;
  };
  don_hang: {
    danh_sach_san_pham: ShopeeInvoiceProduct[];
    ghi_chu: string | null;
  };
  /** Khối lượng tối đa ghi trên nhãn, đơn vị gam (vd 7100 cho "7,100 g"). */
  khoi_luong_toi_da_gram: number | null;
  tai_chinh: {
    /** Amount to collect from recipient, in VND (integer). */
    tien_thu_nguoi_nhan: number | null;
  };
}
