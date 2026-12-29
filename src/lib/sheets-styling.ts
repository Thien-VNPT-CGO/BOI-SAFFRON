import { sheets_v4 } from "googleapis";
import { ORDER_STATUS_META, PAYMENT_STATUS_META } from "@/lib/constants";
import {
  DATA_START_INDEX,
  DATA_START_ROW,
  GRID_ROWS,
  HEADER_ROW,
  PALETTE,
  SheetTabSpec,
  colLetter,
} from "@/lib/sheets-layout";

type CellFormat = sheets_v4.Schema$CellFormat;
type Request = sheets_v4.Schema$Request;
type GridRange = sheets_v4.Schema$GridRange;

/**
 * Google Sheets API chỉ chấp nhận một tập trường phẳng cho ConditionalFormatRule.format
 * (bold, italic, strikethrough, foregroundColor, foregroundColorStyle, backgroundColor,
 * backgroundColorStyle) — không dùng textFormat lồng nhau. Type Schema$CellFormat của
 * googleapis lại mô tả CellFormat đầy đủ nên phải ép kiểu khi gửi request.
 */
type ConditionalFormatRuleFormat = {
  backgroundColor?: sheets_v4.Schema$Color;
  foregroundColor?: sheets_v4.Schema$Color;
  bold?: boolean;
};

function conditionalFormat(fmt: ConditionalFormatRuleFormat): CellFormat {
  return fmt as unknown as CellFormat;
}

/* ============================================================================
 *  TIỆN ÍCH MÀU SẮC & TOẠ ĐỘ Ô
 * ========================================================================== */
export function hexToRgb(hex: string): sheets_v4.Schema$Color {
  const h = hex.replace("#", "");
  return {
    red: parseInt(h.slice(0, 2), 16) / 255,
    green: parseInt(h.slice(2, 4), 16) / 255,
    blue: parseInt(h.slice(4, 6), 16) / 255,
  };
}

/** GridRange 0-based, end không bao gồm */
function range(
  sheetId: number,
  startRow: number,
  endRow: number,
  startCol: number,
  endCol: number
): GridRange {
  return {
    sheetId,
    startRowIndex: startRow,
    endRowIndex: endRow,
    startColumnIndex: startCol,
    endColumnIndex: endCol,
  };
}

function repeatCell(r: GridRange, format: CellFormat): Request {
  return {
    repeatCell: {
      range: r,
      cell: { userEnteredFormat: format },
      fields: "userEnteredFormat",
    },
  };
}

/* ============================================================================
 *  GIÁ TRỊ CHO 5 DÒNG ĐẦU (BANNER + KPI + TIÊU ĐỀ CỘT)
 * ========================================================================== */
export function buildHeaderValueData(spec: SheetTabSpec): sheets_v4.Schema$ValueRange[] {
  const data: sheets_v4.Schema$ValueRange[] = [
    { range: `A1`, values: [[spec.title]] },
    { range: `A2`, values: [[spec.subtitle]] },
  ];
  for (const kpi of spec.kpis) {
    const col = colLetter(kpi.startCol);
    data.push({ range: `${col}3`, values: [[kpi.label]] });
    data.push({ range: `${col}4`, values: [[kpi.formula]] });
  }
  data.push({ range: `A${HEADER_ROW}`, values: [spec.headers] });
  return data;
}

/* ============================================================================
 *  THUỘC TÍNH TAB KHI TẠO MỚI (addSheet)
 * ========================================================================== */
export function buildNewSheetProperties(
  spec: SheetTabSpec,
  index: number
): sheets_v4.Schema$SheetProperties {
  return {
    title: spec.tabName,
    index,
    tabColor: hexToRgb(spec.tabColor),
    gridProperties: {
      rowCount: GRID_ROWS,
      columnCount: spec.headers.length,
      frozenRowCount: HEADER_ROW,
      // Không đóng băng cột A: banner (dòng 1–2) và thẻ KPI (dòng 3–4) gộp ô xuyên qua cột A,
      // Google Sheets không cho phép gộp ô giữa cột đóng băng và cột không đóng băng.
      frozenColumnCount: 0,
    },
  };
}

/* ============================================================================
 *  BỘ REQUEST ĐỊNH DẠNG GIAO DIỆN ĐẸP CHO 1 TAB
 * ========================================================================== */
export function buildTabStyleRequests(
  sheetId: number,
  spec: SheetTabSpec,
  currentRowCount: number = GRID_ROWS
): Request[] {
  const reqs: Request[] = [];
  const lastCol = spec.headers.length - 1; // 0-based
  const totalCols = spec.headers.length;
  const font = "Arial";
  // Không thu hẹp grid nếu tab đang có nhiều dòng hơn GRID_ROWS (tránh mất dữ liệu ngoài vùng chuẩn)
  const rowCount = Math.max(GRID_ROWS, currentRowCount);

  // 1) Cố định thuộc tính tab (đóng băng 5 dòng đầu, đủ dòng/cột; KHÔNG đóng băng cột A
  //    vì banner/KPI cần gộp ô xuyên qua cột A — Sheets không cho gộp cột đóng băng với cột thường)
  reqs.push({
    updateSheetProperties: {
      properties: {
        sheetId,
        tabColor: hexToRgb(spec.tabColor),
        gridProperties: {
          rowCount,
          columnCount: totalCols,
          frozenRowCount: HEADER_ROW,
          frozenColumnCount: 0,
        },
      },
      fields:
        "tabColor,gridProperties.rowCount,gridProperties.columnCount,gridProperties.frozenRowCount,gridProperties.frozenColumnCount",
    },
  });

  // 2) Gộp ô banner + từng thẻ KPI
  reqs.push({
    mergeCells: { range: range(sheetId, 0, 1, 0, totalCols), mergeType: "MERGE_ROWS" },
  });
  reqs.push({
    mergeCells: { range: range(sheetId, 1, 2, 0, totalCols), mergeType: "MERGE_ROWS" },
  });
  for (const kpi of spec.kpis) {
    reqs.push({
      mergeCells: {
        range: range(sheetId, 2, 3, kpi.startCol, kpi.endCol + 1),
        mergeType: "MERGE_ROWS",
      },
    });
    reqs.push({
      mergeCells: {
        range: range(sheetId, 3, 4, kpi.startCol, kpi.endCol + 1),
        mergeType: "MERGE_ROWS",
      },
    });
  }

  // 3) Chiều cao các dòng đầu: banner / subtitle / KPI label / KPI value / header
  [50, 26, 22, 38, 46].forEach((px, rowIndex) => {
    reqs.push({
      updateDimensionProperties: {
        range: { sheetId, dimension: "ROWS", startIndex: rowIndex, endIndex: rowIndex + 1 },
        properties: { pixelSize: px },
        fields: "pixelSize",
      },
    });
  });

  // 4) Độ rộng từng cột
  spec.widths.forEach((px, colIndex) => {
    reqs.push({
      updateDimensionProperties: {
        range: {
          sheetId,
          dimension: "COLUMNS",
          startIndex: colIndex,
          endIndex: colIndex + 1,
        },
        properties: { pixelSize: px },
        fields: "pixelSize",
      },
    });
  });

  // 5) Banner (dòng 1): nền đỏ rượu vang, chữ trắng đậm
  reqs.push(
    repeatCell(range(sheetId, 0, 1, 0, totalCols), {
      backgroundColor: hexToRgb(PALETTE.brandRed),
      textFormat: {
        foregroundColor: hexToRgb(PALETTE.white),
        fontSize: 16,
        bold: true,
        fontFamily: font,
      },
      horizontalAlignment: "LEFT",
      verticalAlignment: "MIDDLE",
      padding: { left: 16, right: 12 },
    })
  );

  // 6) Subtitle (dòng 2): nền vàng kem, chữ đỏ đô
  reqs.push(
    repeatCell(range(sheetId, 1, 2, 0, totalCols), {
      backgroundColor: hexToRgb(PALETTE.goldSoft),
      textFormat: {
        foregroundColor: hexToRgb(PALETTE.brandRedDark),
        fontSize: 10,
        bold: false,
        fontFamily: font,
      },
      horizontalAlignment: "LEFT",
      verticalAlignment: "MIDDLE",
      padding: { left: 16, right: 12 },
    })
  );

  // 7) Thẻ KPI: nhãn (dòng 3) + giá trị (dòng 4)
  for (const kpi of spec.kpis) {
    reqs.push(
      repeatCell(range(sheetId, 2, 3, kpi.startCol, kpi.endCol + 1), {
        backgroundColor: hexToRgb("#F3DFB4"),
        textFormat: {
          foregroundColor: hexToRgb(PALETTE.brandRedDark),
          fontSize: 9,
          bold: true,
          fontFamily: font,
        },
        horizontalAlignment: "LEFT",
        verticalAlignment: "MIDDLE",
        padding: { left: 12, right: 8 },
      })
    );
    reqs.push(
      repeatCell(range(sheetId, 3, 4, kpi.startCol, kpi.endCol + 1), {
        backgroundColor: hexToRgb(PALETTE.cream),
        textFormat: {
          foregroundColor: hexToRgb(PALETTE.brandRed),
          fontSize: 15,
          bold: true,
          fontFamily: font,
        },
        horizontalAlignment: "LEFT",
        verticalAlignment: "MIDDLE",
        padding: { left: 12, right: 8 },
        numberFormat: { type: "NUMBER", pattern: "#,##0" },
      })
    );
  }

  // Đường kẻ trắng ngăn cách các thẻ KPI
  const whiteBorder = { style: "SOLID" as const, width: 2, color: hexToRgb(PALETTE.white) };
  reqs.push({
    updateBorders: {
      range: range(sheetId, 2, 4, 0, totalCols),
      top: whiteBorder,
      bottom: whiteBorder,
      left: whiteBorder,
      right: whiteBorder,
      innerHorizontal: { style: "SOLID", width: 3, color: hexToRgb(PALETTE.white) },
      innerVertical: { style: "SOLID", width: 3, color: hexToRgb(PALETTE.white) },
    },
  });

  // 8) Dòng tiêu đề cột (dòng 5): nền đỏ đô, chữ trắng in hoa, canh giữa, wrap
  reqs.push(
    repeatCell(range(sheetId, HEADER_ROW - 1, HEADER_ROW, 0, totalCols), {
      backgroundColor: hexToRgb(PALETTE.brandRed),
      textFormat: {
        foregroundColor: hexToRgb(PALETTE.white),
        fontSize: 10,
        bold: true,
        fontFamily: font,
      },
      horizontalAlignment: "CENTER",
      verticalAlignment: "MIDDLE",
      wrapStrategy: "WRAP",
      padding: { top: 4, bottom: 4, left: 4, right: 4 },
    })
  );
  reqs.push({
    updateBorders: {
      range: range(sheetId, HEADER_ROW - 1, HEADER_ROW, 0, totalCols),
      top: { style: "SOLID", width: 2, color: hexToRgb(PALETTE.gold) },
      bottom: { style: "SOLID", width: 2, color: hexToRgb(PALETTE.gold) },
      innerVertical: { style: "SOLID", width: 1, color: hexToRgb(PALETTE.brandRedLight) },
    },
  });

  // 8b) Bật bộ lọc (filter) trên dòng tiêu đề cột — lọc/sắp xếp dữ liệu ngay trên Sheet
  reqs.push({
    setBasicFilter: {
      filter: {
        range: range(sheetId, HEADER_ROW - 1, GRID_ROWS, 0, totalCols),
      },
    },
  });

  // 9) Định dạng nền cho toàn bộ vùng dữ liệu (dòng 6 → hết grid)
  const baseDataFormat: CellFormat = {
    textFormat: {
      foregroundColor: hexToRgb(PALETTE.text),
      fontSize: 10,
      fontFamily: font,
    },
    verticalAlignment: "TOP",
    wrapStrategy: "WRAP",
    padding: { top: 4, bottom: 4, left: 6, right: 6 },
  };
  reqs.push(
    repeatCell(range(sheetId, DATA_START_INDEX, GRID_ROWS, 0, totalCols), baseDataFormat)
  );

  // 10) Định dạng riêng từng cột: ngày, tiền, căn giữa, cột Mã đơn
  for (let c = 0; c < totalCols; c++) {
    const colRange = range(sheetId, DATA_START_INDEX, GRID_ROWS, c, c + 1);
    let fmt: CellFormat | null = null;

    if (spec.moneyCols.includes(c)) {
      fmt = {
        ...baseDataFormat,
        horizontalAlignment: "RIGHT",
        numberFormat: { type: "NUMBER", pattern: "#,##0" },
      };
    } else if (spec.dateCols.includes(c)) {
      fmt = {
        ...baseDataFormat,
        horizontalAlignment: "CENTER",
        numberFormat: { type: "DATE", pattern: "dd/mm/yyyy" },
      };
    } else if (c === 0) {
      fmt = {
        ...baseDataFormat,
        horizontalAlignment: "CENTER",
        textFormat: {
          foregroundColor: hexToRgb(PALETTE.brandRed),
          fontSize: 10,
          bold: true,
          fontFamily: font,
        },
      };
    } else if (spec.centerCols.includes(c)) {
      fmt = { ...baseDataFormat, horizontalAlignment: "CENTER" };
    }

    if (fmt) reqs.push(repeatCell(colRange, fmt));
  }

  // 11) Màu nền xen kẽ (banding) cho vùng dữ liệu
  reqs.push({
    addBanding: {
      bandedRange: {
        range: range(sheetId, DATA_START_INDEX, GRID_ROWS, 0, totalCols),
        rowProperties: {
          firstBandColor: hexToRgb(PALETTE.white),
          secondBandColor: hexToRgb(PALETTE.bandAlt),
        },
      },
    },
  });

  // 12) Định dạng có điều kiện: Trạng thái thanh toán, Trạng thái đơn hàng, Giao quá hạn
  const addTextRule = (
    col: number,
    label: string,
    bg: string,
    fg: string,
    bold = true
  ) => {
    reqs.push({
      addConditionalFormatRule: {
        index: 0,
        rule: {
          ranges: [range(sheetId, DATA_START_INDEX, GRID_ROWS, col, col + 1)],
          booleanRule: {
            condition: { type: "TEXT_EQ", values: [{ userEnteredValue: label }] },
            format: conditionalFormat({
              backgroundColor: hexToRgb(bg),
              foregroundColor: hexToRgb(fg),
              bold,
            }),
          },
        },
      },
    });
  };

  const paymentColors: Record<string, { bg: string; fg: string }> = {
    UNPAID: { bg: "#FEE2E2", fg: "#B91C1C" },
    DEPOSITED: { bg: "#FEF3C7", fg: "#92400E" },
    PAID_FULL: { bg: "#D1FAE5", fg: "#047857" },
    COD: { bg: "#DBEAFE", fg: "#1D4ED8" },
    DEBT: { bg: "#EDE9FE", fg: "#5B21B6" },
  };
  for (const [key, meta] of Object.entries(PAYMENT_STATUS_META)) {
    const c = paymentColors[key] || { bg: "#F1F5F9", fg: "#334155" };
    addTextRule(spec.paymentCol, meta.label, c.bg, c.fg);
  }

  const statusColors: Record<string, { bg: string; fg: string }> = {
    NEW: { bg: "#E5E7EB", fg: "#374151" },
    CONFIRMED: { bg: "#CFFAFE", fg: "#155E75" },
    PACKING: { bg: "#EDE9FE", fg: "#5B21B6" },
    SHIPPING: { bg: "#DBEAFE", fg: "#1D4ED8" },
    DELIVERED: { bg: "#D1FAE5", fg: "#047857" },
    CANCELLED: { bg: "#FEE2E2", fg: "#B91C1C" },
  };
  for (const [key, meta] of Object.entries(ORDER_STATUS_META)) {
    const c = statusColors[key] || { bg: "#F1F5F9", fg: "#334155" };
    addTextRule(spec.statusCol, meta.label, c.bg, c.fg);
  }

  // Cảnh báo ngày giao đã qua mà đơn chưa giao / chưa hủy.
  // Viết dạng nhân boolean (không dùng AND/COUNTIFS nhiều đối số) để không phụ thuộc
  // dấu phân cách đối số theo locale của Google Sheets (dấu phẩy hay dấu chấm phẩy).
  const deliveryL = colLetter(spec.deliveryCol);
  const statusL = colLetter(spec.statusCol);
  const dRef = `$${deliveryL}${DATA_START_ROW}`;
  const sRef = `$${statusL}${DATA_START_ROW}`;
  const overdueFormula =
    `=(${dRef}<>"")*ISDATE(${dRef})*(${dRef}<TODAY())` +
    `*(${sRef}<>"${ORDER_STATUS_META.DELIVERED.label}")` +
    `*(${sRef}<>"${ORDER_STATUS_META.CANCELLED.label}")`;
  reqs.push({
    addConditionalFormatRule: {
      index: 0,
      rule: {
        ranges: [
          range(sheetId, DATA_START_INDEX, GRID_ROWS, spec.deliveryCol, spec.deliveryCol + 1),
        ],
        booleanRule: {
          condition: { type: "CUSTOM_FORMULA", values: [{ userEnteredValue: overdueFormula }] },
          format: conditionalFormat({
            backgroundColor: hexToRgb("#FDE2E1"),
            foregroundColor: hexToRgb("#B91C1C"),
            bold: true,
          }),
        },
      },
    },
  });

  // 13) Cột "File Logo (PDF)" (cột cuối cùng): tô xanh gạch chân cho các ô có link file
  const logoCol = totalCols - 1;
  const logoL = colLetter(logoCol);
  reqs.push({
    addConditionalFormatRule: {
      index: 0,
      rule: {
        ranges: [range(sheetId, DATA_START_INDEX, GRID_ROWS, logoCol, logoCol + 1)],
        booleanRule: {
          condition: {
            type: "CUSTOM_FORMULA",
            values: [{ userEnteredValue: `=LEFT($${logoL}${DATA_START_ROW},4)="http"` }],
          },
          format: conditionalFormat({
            foregroundColor: hexToRgb("#1D4ED8"),
            bold: true,
          }),
        },
      },
    },
  });

  return reqs;
}
