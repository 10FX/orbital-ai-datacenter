import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({viewport:{width:1080,height:690}});
  if (process.env.STUDIO_EXPORT) await mkdir(process.env.STUDIO_EXPORT, {recursive:true});
  const errors = [];
  page.on("pageerror", e => { errors.push(e.message); console.error(e.message); });
  await page.goto(process.argv[2] ?? "http://localhost:5183/");
  const loaded = () => page.waitForFunction(() => document.querySelector("aside")?.innerText.includes("triangles"));
  await loaded();
  const names = await page.locator("#part option").evaluateAll(options => options.map(o => o.value));
  assert.equal(new Set(names).size, names.length);
  for (const name of names) {
    await page.selectOption("#part",name);
    await loaded();
    const text = await page.locator("aside").innerText();
    const reference=page.locator("#reference");
    const relevant=!["laser","astronaut","gputray","rack","rackbank","compute"].includes(name);
    assert.equal(await reference.isVisible(),relevant,name);
    if(relevant) {
      assert.match(await reference.getAttribute("href"),/^https:\/\//);
      assert.ok((await reference.getAttribute("title")).length>20,name);
    } else assert.equal(await reference.getAttribute("href"),null);
    assert.doesNotMatch(text,/NaN|Infinity|^0 triangles/m);
    console.log(name,text.split("\n")[1]);
    if (["laser","rack","satellite","station"].includes(name)) {
      const timeline = page.locator("#timeline");
      await page.click("#animate");
      await page.waitForFunction(()=>document.querySelector("#timeline").valueAsNumber<1000);
      await timeline.evaluate(el=>{el.value="250";el.dispatchEvent(new Event("input"));});
      assert.equal(await page.getAttribute("#animate","aria-pressed"),"false");
      assert.equal(await timeline.inputValue(),"250");
      await page.selectOption("#piece","0");
      assert.ok(await timeline.isHidden());
      await page.keyboard.press("Escape");
      assert.ok(await timeline.isVisible());
      assert.equal(await timeline.inputValue(),"1000");
    }
    if (process.env.STUDIO_EXPORT || name === "solar" || name === "cfrp_3m") {
      const [dl] = await Promise.all([page.waitForEvent("download"),page.click("#export")]);
      assert.equal(await dl.failure(),null);
      if (process.env.STUDIO_EXPORT) await dl.saveAs(process.env.STUDIO_EXPORT+"/"+name+".glb");
    }
    if (name === "solar" || name === "cfrp_3m") {
      if (name === "solar") {
        await page.locator("#fields input").first().fill("18");
        await page.locator("#fields input").first().press("Tab");
        await loaded();
        assert.match(await page.locator("aside").innerText(),/18590/);
      } else {
        const opts = await page.locator("#piece option").allTextContents();
        for (const label of ["Diagonale","Longeron","Nœud","Traverse"]) assert.ok(opts.some(s=>s.includes(label)),label);
      }
      await page.selectOption("#piece","0");
      await page.keyboard.press("Escape");
      assert.equal(await page.inputValue("#piece"),"-1");
    }
    if (name === "hall") {
      await page.selectOption("#piece","0");
      await page.selectOption("#island","0");
      await page.keyboard.press("Escape");
    }
  }
  assert.deepEqual(errors,[]);
  console.log(names.length+" views OK");
} finally {
  await browser.close();
}
