import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const script = await readFile(
  new URL(
    "../../crates/desktop/src/student_sync/mail-sync.js",
    import.meta.url,
  ),
  "utf8",
);
const mail = "https://mail.sjtu.edu.cn/zimbra/mail";
function probe({
  url = mail,
  folder,
  labels = [],
  login = false,
  challenge = false,
  child = false,
} = {}) {
  const window = {
    ZmFolder: { ID_INBOX: 2 },
    appCtxt: {
      getFolderTree() {
        return {
          getById(id) {
            assert.equal(id, 2);
            return folder;
          },
        };
      },
    },
  };
  const document = {
    querySelectorAll(selector) {
      if (selector.includes("one-time-code"))
        return challenge ? [label("")] : [];
      if (selector.includes("password")) return login ? [label("")] : [];
      if (selector.includes("zti__main_Mail__2_textCell")) return labels;
      assert.fail("Unexpected DOM lookup");
    },
    get title() {
      assert.fail("No title access");
    },
    get cookie() {
      assert.fail("No cookie access");
    },
    get body() {
      assert.fail("No document-wide scan");
    },
  };
  const result = runInNewContext(`(${script})()`, {
    window,
    top: child ? {} : window,
    document,
    location: new URL(url),
    URL,
  });
  return JSON.parse(JSON.stringify(result));
}
function label(text, blocked = false) {
  return {
    checkVisibility: () => true,
    getClientRects: () => [{}],
    closest: (selector) => blocked && selector.includes("article"),
    querySelector: () => null,
    getAttribute: () => null,
    get innerText() {
      if (blocked) assert.fail("Read outside a folder control");
      return text;
    },
  };
}
test("only emit a validated inbox count, including explicit zero", () => {
  const folder = {
    id: "2",
    isZmFolder: true,
    numUnread: 0,
    get name() {
      assert.fail("Folder label not needed");
    },
  };
  assert.deepEqual(probe({ folder }), { status: "ready", unread: 0 });
  assert.deepEqual(
    probe({ folder: { id: 2, isZmFolder: true, numUnread: "13" } }),
    { status: "ready", unread: 13 },
  );
  for (const numUnread of [
    null,
    undefined,
    -1,
    1.5,
    Infinity,
    "99+",
    "",
    false,
  ]) {
    assert.deepEqual(
      probe({ folder: { id: 2, isZmFolder: true, numUnread } }),
      { status: "unavailable" },
    );
  }
  for (const bad of [
    { id: 3, isZmFolder: true },
    { id: 2, isZmFolder: false },
    { id: 2, isZmFolder: true, link: true },
  ]) {
    assert.deepEqual(probe({ folder: { ...bad, numUnread: 7 } }), {
      status: "unavailable",
    });
  }
});
test("only accept exact labels, never guess from an absent or conflicting badge", () => {
  assert.deepEqual(
    probe({ labels: [label("Inbox (77)", true), label("收件箱（16）")] }),
    { status: "ready", unread: 16 },
  );
  assert.deepEqual(probe({ labels: [label("Inbox (3)")] }), {
    status: "ready",
    unread: 3,
  });
  for (const labels of [
    [],
    [label("Inbox")],
    [label("Inbox (99+)")],
    [label("收件箱 4"), label("收件箱 5")],
  ]) {
    assert.deepEqual(probe({ labels }), { status: "unavailable" });
  }
});
test("login, verification, wrong origin, wrong route and subframes never return a count", () => {
  const labels = [label("Inbox (42)")];
  for (const url of [
    "http://mail.sjtu.edu.cn/",
    "https://mail.sjtu.edu.cn.invalid/",
    "https://mail.sjtu.edu.cn:8443/",
    "https://mail.sjtu.edu.cn/zimbra/message",
  ]) {
    assert.deepEqual(probe({ url, labels }), { status: "unavailable" });
  }
  assert.deepEqual(probe({ labels, child: true }), { status: "unavailable" });
  assert.deepEqual(probe({ labels, login: true }), { status: "needs_login" });
  assert.deepEqual(probe({ url: "https://jaccount.sjtu.edu.cn/", labels }), {
    status: "needs_login",
  });
  assert.deepEqual(probe({ labels, challenge: true }), {
    status: "needs_action",
  });
});
