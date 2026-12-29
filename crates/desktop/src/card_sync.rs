//! Read only the two account pages linked by the university card portal.
//! Neither the response nor any new session state leaves this request.
use crate::credentials::CampusCookie;
use reqwest::{blocking::Client, cookie::Jar, Url};
use scraper::{Html, Selector};
use serde_json::{json, Value};
use std::{
    io::Read,
    sync::Arc,
    time::{Duration, Instant},
};

const CARD: &str = "weixin.sjtu.edu.cn";
const LOGIN: &str = "jaccount.sjtu.edu.cn";
const BILL: &str = "/xxzx/sjtu-net/ecard/ecardbill.php";
const BALANCE: &str = "/xxzx/sjtu-net/ecard/ecardbalance.php";

pub(crate) fn read(cookies: &[CampusCookie], kind: &str) -> Value {
    let path = match kind {
        "bill" => BILL,
        "balance" => BALANCE,
        _ => return json!({"status":"unavailable"}),
    };
    match fetch(cookies, path) {
        Ok(page) => parse(&page, path),
        Err(status) => json!({"status":status}),
    }
}
fn allowed(url: &Url, path: &str) -> bool {
    url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
        && match url.host_str() {
            Some(CARD) => url.path() == path,
            Some(LOGIN) => matches!(url.path(), "/oauth2/authorize" | "/jaccount/jalogin"),
            _ => false,
        }
}
fn fetch(cookies: &[CampusCookie], path: &str) -> Result<Html, &'static str> {
    let jar = Arc::new(Jar::default());
    let mut has_session = false;
    for cookie in cookies
        .iter()
        .filter(|c| c.valid() && c.domain.trim_start_matches('.') == LOGIN)
    {
        let origin = Url::parse(&cookie.url()).map_err(|_| "needs_login")?;
        jar.add_cookie_str(&cookie.header(), &origin);
        has_session = true;
    }
    if !has_session {
        return Err("needs_login");
    }
    let client = Client::builder()
        .cookie_provider(jar)
        .user_agent(crate::USER_AGENT)
        .redirect(reqwest::redirect::Policy::none())
        .https_only(true)
        .no_proxy()
        .build()
        .map_err(|_| "unavailable")?;
    let mut url = Url::parse(&format!("https://{CARD}{path}")).unwrap();
    let deadline = Instant::now() + Duration::from_secs(16);
    for _ in 0..10 {
        if !allowed(&url, path) {
            return Err("needs_action");
        }
        let remaining = deadline
            .checked_duration_since(Instant::now())
            .ok_or("unavailable")?;
        let res = client
            .get(url.clone())
            .timeout(remaining.min(Duration::from_secs(6)))
            .send()
            .map_err(|_| "unavailable")?;
        let code = res.status();
        if code.is_redirection() {
            let next = res
                .headers()
                .get("location")
                .and_then(|x| x.to_str().ok())
                .ok_or("unavailable")?;
            url = url.join(next).map_err(|_| "unavailable")?;
            if url.scheme() == "http" {
                url.set_scheme("https").map_err(|_| "unavailable")?
            }
            continue;
        }
        if code.is_server_error() || code.as_u16() == 429 {
            return Err("unavailable");
        }
        if matches!(code.as_u16(), 401 | 403) || url.host_str() == Some(LOGIN) {
            return Err("needs_login");
        }
        if !code.is_success() {
            return Err("unavailable");
        }
        let mut html = String::new();
        res.take(2_097_153)
            .read_to_string(&mut html)
            .map_err(|_| "unavailable")?;
        if html.len() > 2_097_152 {
            return Err("unavailable");
        }
        return Ok(Html::parse_document(&html));
    }
    Err("needs_action")
}

// The portal shows signed decimal yuan. Keep sums in fen, including integer
// and one-decimal amounts, and reject malformed or implausibly large values.
fn cents(value: &str) -> Option<i64> {
    let s = value
        .trim()
        .trim_end_matches('元')
        .trim()
        .trim_start_matches(['¥', '￥'])
        .trim();
    let negative = s.starts_with('-');
    let n = s.strip_prefix(['+', '-']).unwrap_or(s);
    let (whole, frac) = n.split_once('.').unwrap_or((n, ""));
    if whole.is_empty()
        || whole.len() > 7
        || frac.len() > 2
        || n.ends_with('.')
        || !whole
            .bytes()
            .chain(frac.bytes())
            .all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let amount = whole.parse::<i64>().ok()? * 100
        + match frac.len() {
            0 => 0,
            1 => frac.parse::<i64>().ok()? * 10,
            _ => frac.parse::<i64>().ok()?,
        };
    Some(if negative { -amount } else { amount })
}
fn selector(s: &str) -> Selector {
    Selector::parse(s).unwrap()
}
fn parse(page: &Html, path: &str) -> Value {
    if page
        .select(&selector("input[type=password]"))
        .next()
        .is_some()
    {
        return json!({"status":"needs_login"});
    }
    if path == BALANCE {
        let pattern=regex::Regex::new(r"^(?:校园卡|当前|卡内|卡上|电子钱包|卡)?余额[:：]?[¥￥]?(-?[0-9]{1,7}(?:\.[0-9]{1,2})?)元$").unwrap();
        let balances = page
            .select(&selector("strong"))
            .filter_map(|el| {
                let text = el
                    .text()
                    .collect::<String>()
                    .replace(char::is_whitespace, "");
                cents(pattern.captures(&text)?.get(1)?.as_str())
            })
            .collect::<Vec<_>>();
        return match balances.as_slice() {
            [v] => json!({"status":"ready","balanceCents":v}),
            [] => json!({"status":"unavailable"}),
            _ => json!({"status":"needs_action"}),
        };
    }
    let th = selector("th");
    let table_selector = selector("table");
    let mut tables = page.select(&table_selector).filter(|table| {
        let header = table
            .select(&th)
            .take(3)
            .map(|cell| {
                cell.text()
                    .collect::<String>()
                    .replace(char::is_whitespace, "")
            })
            .collect::<Vec<_>>();
        matches!(header.as_slice(), [date, amount, balance]
            if date.contains("消费日期") && date.contains("地点")
                && amount.contains("交易") && balance.contains("卡余额"))
    });
    let Some(table) = tables.next() else {
        return json!({"status":"unavailable"});
    };
    if tables.next().is_some() {
        return json!({"status":"needs_action"});
    }
    bill(table)
}
fn day(value: &str) -> Option<String> {
    let raw = value.get(..10)?;
    let mut fields = raw.split('-');
    let date = cookie::time::Date::from_calendar_date(
        fields.next()?.parse().ok()?,
        cookie::time::Month::try_from(fields.next()?.parse::<u8>().ok()?).ok()?,
        fields.next()?.parse().ok()?,
    )
    .ok()?;
    if date.to_string() != raw {
        return None;
    }
    Some(raw.to_owned())
}
fn bill(table: scraper::ElementRef<'_>) -> Value {
    use std::collections::BTreeMap;
    let mut days = BTreeMap::<String, i64>::new();
    let mut shops = BTreeMap::<String, i64>::new();
    let (mut total, mut count, mut skipped, mut records) = (0i64, 0, 0, 0);
    let cell = selector("td");
    for row in table.select(&selector("tr")) {
        let cells = row.select(&cell).collect::<Vec<_>>();
        // Ignore the separate recharge and expenditure subtotals, and never
        // infer the current balance from the third (historical balance) column.
        let [context, amount, _] = cells.as_slice() else {
            continue;
        };
        let mut parts = context.text().map(str::trim).filter(|s| !s.is_empty());
        let (Some(date), Some(delta)) = (
            parts.next().and_then(day),
            cents(&amount.text().collect::<String>()),
        ) else {
            skipped += 1;
            continue;
        };
        records += 1;
        if delta >= 0 {
            continue;
        }
        let cost = -delta;
        total += cost;
        count += 1;
        *days.entry(date).or_default() += cost;
        if let Some(shop) = parts.find(|s| {
            s.chars().count() <= 48
                && s.chars().any(char::is_alphabetic)
                && !s.contains(['@', '<', '>'])
                && !s.chars().any(char::is_control)
                && ![
                    "卡号",
                    "姓名",
                    "学号",
                    "账号",
                    "持卡人",
                    "身份",
                    "流水号",
                    "交易号",
                    "密码",
                    "token",
                    "http",
                ]
                .iter()
                .any(|v| s.contains(v))
                && !s
                    .as_bytes()
                    .windows(6)
                    .any(|a| a.iter().all(u8::is_ascii_digit))
        }) {
            *shops.entry(shop.to_owned()).or_default() += cost;
        }
    }
    if records == 0 {
        let empty = table.text().any(|t| {
            ["暂无记录", "暂无流水", "无交易记录", "没有消费记录"]
                .iter()
                .any(|m| t.contains(m))
        });
        return json!({"status":if empty&&skipped==0{"empty"}else{"unavailable"}});
    }
    let mut shops = shops.into_iter().collect::<Vec<_>>();
    shops.sort_by_key(|(_, amount)| std::cmp::Reverse(*amount));
    let merchants = shops
        .into_iter()
        .take(5)
        .map(|(name, cents)| json!({"name":name,"cents":cents}))
        .collect::<Vec<_>>();
    let days = days
        .into_iter()
        .rev()
        .take(7)
        .map(|(day, cents)| json!({"day":day,"cents":cents}))
        .collect::<Vec<_>>();
    json!({"status":"ready","count":count,"skipped":skipped,"totalCents":total,"merchants":merchants,"days":days})
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires an explicitly selected signed-in profile"]
    fn live_card_reads() {
        let path = std::env::var("GESUS_READ_ONLY_PROFILE").unwrap();
        let client = crate::credentials::CredentialVault::load(std::path::Path::new(&path));
        for kind in ["balance", "bill"] {
            let summary = read(&client.cookies, kind);
            assert!(
                summary["status"] == "ready" || kind == "bill" && summary["status"] == "empty",
                "card {kind} unavailable"
            );
            if kind == "balance" {
                assert!(summary["balanceCents"].is_i64());
            } else if summary["status"] == "ready" {
                assert!(
                    summary["totalCents"].is_i64()
                        && summary["days"].is_array()
                        && summary["merchants"].is_array()
                );
            }
        }
    }
    fn statement(rows: &str) -> Value {
        parse(&Html::parse_document(&format!("<table><tr><th>消费日期<br>地点</th><th>交易</th><th>卡余额</th></tr>{rows}</table>")),BILL)
    }

    #[test]
    fn no_credentials_or_unrecognized_query_never_starts_a_session() {
        assert_eq!(read(&[], "bill"), json!({"status":"needs_login"}));
        assert_eq!(read(&[], "other"), json!({"status":"unavailable"}));
    }
    #[test]
    fn redirects_stay_on_read_only_route() {
        let ok = |s: &str| allowed(&Url::parse(s).unwrap(), BILL);
        assert!(ok("https://jaccount.sjtu.edu.cn/oauth2/authorize"));
        assert!(ok("https://jaccount.sjtu.edu.cn/jaccount/jalogin"));
        assert!(ok(
            "https://weixin.sjtu.edu.cn/xxzx/sjtu-net/ecard/ecardbill.php?code=fixture"
        ));
        for url in [
            "https://weixin.sjtu.edu.cn/xxzx/sjtu-net/ecard/ecardlost.php",
            "https://example.org/",
            "https://jaccount.sjtu.edu.cn/logout",
            "https://jaccount.sjtu.edu.cn:4433/oauth2/authorize",
            "http://jaccount.sjtu.edu.cn/oauth2/authorize",
            "https://name@jaccount.sjtu.edu.cn/oauth2/authorize",
        ] {
            assert!(!ok(url));
        }
    }
    #[test]
    fn balance_keeps_only_the_current_card_figure() {
        let balance = |s: &str| parse(&Html::parse_document(s), BALANCE);
        assert_eq!(balance("<strong>校园卡余额</strong><div>姓名：Sample</div><strong>卡余额： 63.2 元</strong><table><tr><td>过渡余额：</td><td>17元</td></tr></table>"),json!({"status":"ready","balanceCents":6320}));
        assert_eq!(balance("<strong>余额：0元</strong>")["balanceCents"], 0);
        assert_eq!(
            balance("<strong>余额：0元</strong><strong>余额：2元</strong>")["status"],
            "needs_action"
        );
        assert_eq!(
            balance("<strong>过渡余额：15元</strong>")["status"],
            "unavailable"
        );
        assert_eq!(balance("<input type='password'>")["status"], "needs_login");
    }
    #[test]
    fn only_debits_are_aggregated_no_raw_rows_or_identifiers() {
        let s=statement("<tr><td>2026-10-21 10:00<br>Dining Hall<br>Private detail</td><td>-10.66</td><td>30</td></tr>
          <tr><td>2026-10-22 10:00<br>充值</td><td>100</td><td>130</td></tr>
          <tr><td>2026-10-22 11:30<br>Dining Hall</td><td>-10.1</td><td>119.9</td></tr>
          <tr><td>2026-10-22 12:00<br>商户号123456</td><td>-1</td><td>118.9</td></tr>
          <tr><td>2026-02-30 12:00<br>Shop</td><td>-1</td><td>118.9</td></tr>
          <tr><td>消费支出：</td><td>-21.76元</td></tr>");
        assert_eq!(
            s,
            json!({"status":"ready","count":3,"skipped":1,"totalCents":2176,"days":[{"day":"2026-10-22","cents":1110},{"day":"2026-10-21","cents":1066}],"merchants":[{"name":"Dining Hall","cents":2076}]})
        );
    }
    #[test]
    fn empty_and_unknown_pages_do_not_claim_zero_spending() {
        assert_eq!(
            statement("<tr><td colspan=3>暂无流水</td></tr>")["status"],
            "empty"
        );
        assert_eq!(statement("")["status"], "unavailable");
        assert_eq!(
            statement("<tr><td>2026-12-25</td><td>1.001</td><td>12</td></tr>")["status"],
            "unavailable"
        );
        assert_eq!(
            parse(
                &Html::parse_document("<table><tr><th>卡余额</th></tr></table>"),
                BILL
            )["status"],
            "unavailable"
        );
    }
}
