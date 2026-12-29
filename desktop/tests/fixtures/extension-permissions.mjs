import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";

// Only the temporary extension created by tools-native.mjs is modified here.
export async function reviewExtensionUpdate({
  api,
  extension,
  manager,
  shell,
  until,
}) {
  const read = async (params) => {
    const report = await api("ui.extensions.permissions", params);
    assert(!JSON.stringify(report).includes(extension));
    return report.items.find((item) => item.name === "GC MV3 local test");
  };
  const before = await read();
  assert.deepEqual(before.added, {});
  assert.deepEqual(before.access.granted, ["storage"]);
  const path = join(extension, "manifest.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  manifest.optional_permissions = ["downloads"];
  manifest.optional_host_permissions = ["https://optional.example.org/*"];
  await writeFile(path, JSON.stringify(manifest));
  const sameVersion = await read();
  assert.equal(sameVersion.previous, sameVersion.version);
  assert.deepEqual(sameVersion.added.optional_permissions, ["downloads"]);
  assert.deepEqual(
    sameVersion.added.optional_host_permissions,
    manifest.optional_host_permissions,
  );
  assert.equal(sameVersion.added.granted, undefined);

  manifest.version = "2.0";
  manifest.host_permissions.push("https://additional.example.org/*");
  manifest.content_scripts[0].matches.push("https://scripts.example.org/*");
  await writeFile(path, JSON.stringify(manifest));
  await manager.evaluate(
    (id) => chrome.developerPrivate.reload(id, { failQuietly: true }),
    before.id,
  );
  const update = await until(async () => {
    const item = await read();
    return item?.version === "2.0" && item;
  }, "extension update");
  assert.equal(update.previous, "1.0");
  assert.deepEqual(update.added.host_permissions, [
    "https://additional.example.org/*",
  ]);
  assert.match(update.added.content_scripts[0], /scripts\.example\.org/);
  assert(!update.access.granted.includes("downloads"));
  const stale = await read({
    acknowledge: before.id,
    stamp: sameVersion.stamp,
  });
  assert.deepEqual(stale.added, update.added);
  await until(
    async () =>
      (await shell.locator("#address").inputValue()).startsWith(
        "chrome://extensions",
      ),
    "extension manager active in shell",
  );
  await api("browser.tabs", {
    action: "close",
    tab_id: (await api("state")).active,
  });
  const notice = shell.locator("#dialog[open] .permissions-notice");
  await notice.waitFor({ timeout: 5500 });
  assert.match(await notice.innerText(), /1\.0 → 2\.0/);
  assert.match(await notice.innerText(), /Optional permissions/);
  assert.match(await notice.innerText(), /additional\.example\.org/);
  await notice.locator("[data-review-extension]").click();
  await notice.waitFor({ state: "hidden", timeout: 5000 });
  const reviewed = await read();
  assert.deepEqual(reviewed.added, {});
  assert(!reviewed.access.granted.includes("downloads"));
  console.log(
    "Unpacked manifest, extension update, stale confirmation and permission notice verified",
  );
}
