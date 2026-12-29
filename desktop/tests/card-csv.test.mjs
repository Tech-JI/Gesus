import test from "node:test";
import assert from "node:assert/strict";
import { parseStatement } from "../src/card-csv.ts";
test("local statements separate purchases from credits, invalid dates and refunds", () => {
  const bill = parseStatement(
    '日期,商户,金额,类型\n2026/2/1,"A,B",1.01,消费\n2026-02-01,"A,B",-2.99,支付\n2026/2/31,X,-12,消费\n2026-02-01,Y,10,充值\n2026-02-01,Z,-1,退款',
  );
  assert.deepEqual(bill, {
    total: 400,
    count: 2,
    skipped: 3,
    days: [["2026-02-01", 400]],
    shops: [["A,B", 400]],
  });
});
test("reject ambiguous exports and preserve signed amounts", () => {
  assert.equal(parseStatement("bad,format"), undefined);
  assert.throws(() => parseStatement('"unclosed'));
  assert.equal(
    parseStatement("date,merchant,amount\n2026-02-01,X,10\n2026-02-01,Y,-4.1")
      .total,
    410,
  );
});
