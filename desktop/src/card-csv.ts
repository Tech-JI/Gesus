function csv(raw: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    value = "",
    quoted = false;
  for (let i = 0; i <= raw.length; i++) {
    const c = raw[i];
    if (c === '"') {
      if (quoted && raw[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === "," || c === "\n" || c === undefined)) {
      row.push(value.trim());
      value = "";
      if (row.length > 100 || rows.length > 20000) throw Error();
      if (c !== ",") {
        rows.push(row);
        row = [];
      }
    } else value += c;
  }
  if (quoted) throw Error();
  return rows;
}
function columns(row: string[]) {
  const headers = row.map((v) =>
    v.replace(/\s|[（(]元[）)]/g, "").toLowerCase(),
  );
  const find = (names: string[]) => headers.findIndex((v) => names.includes(v));
  const date = find([
    "消费时间",
    "交易时间",
    "交易日期",
    "日期",
    "时间",
    "date",
    "time",
    "datetime",
  ]);
  const shop = find([
    "消费地点",
    "交易地点",
    "交易商户",
    "商户名称",
    "商户",
    "商家",
    "merchant",
  ]);
  const spend = find(["消费金额", "支出金额", "支出", "spending"]);
  const amount =
    spend >= 0 ? spend : find(["金额", "交易金额", "发生额", "amount"]);
  const type = find(["类型", "交易类型", "交易名称", "业务类型", "type"]);
  if (Math.min(date, shop, amount) < 0) return;
  return { date, shop, amount, type, spend };
}
// Keep imported transactions local and separate from the synced balance.
export function parseStatement(raw: string) {
  const rows = csv(raw);
  const cols = columns(rows.shift() || []);
  if (!cols || rows.length > 20000) return;

  const shops = new Map<string, number>(),
    days = new Map<string, number>();
  let count = 0,
    total = 0,
    skipped = 0;
  for (const row of rows) {
    const d = row[cols.date]?.match(
      /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/,
    );
    const amount = row[cols.amount]?.replace(/^[¥￥]|元$/g, "").trim();
    const shop = row[cols.shop];
    const kind = row[cols.type] || "";
    if (!d || !shop || !/^[-+]?\d{1,7}(?:\.\d{1,2})?$/.test(amount)) {
      skipped++;
      continue;
    }
    const day =
      d[1] + "-" + d[2].padStart(2, "0") + "-" + d[3].padStart(2, "0");
    const cost = Math.abs(Math.round(Number(amount) * 100));
    if (
      !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day
    ) {
      skipped++;
      continue;
    }
    if (
      !cost ||
      (kind
        ? !/^(消费|持卡人消费|刷卡消费|餐费|支出|支付|purchase|payment)$/i.test(
            kind,
          )
        : cols.spend < 0 && Number(amount) >= 0)
    ) {
      skipped++;
      continue;
    }
    count++;
    total += cost;
    shops.set(shop, (shops.get(shop) || 0) + cost);
    days.set(day, (days.get(day) || 0) + cost);
  }
  return {
    count,
    total,
    skipped,
    days: [...days].sort(([a], [b]) => b.localeCompare(a)),
    shops: [...shops].sort((a, b) => b[1] - a[1]),
  };
}
