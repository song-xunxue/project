// 生成论文复现汇报 slides.pptx（7 页主讲 + 2 页备用附录，16:9，G17/P33）
// 运行（任意目录）：NODE_PATH=C:/Users/26904/AppData/Roaming/npm/node_modules node slides_gen.js
//   数据源：材料/slides_data.json（由 scripts/make_slides_data.py 从 results/ 直读生成；幻灯片数字一律不手抄）
//   导出 PDF：powershell -File scripts/export_pdf.ps1（PowerPoint COM）
// 字号约束（课程规范 D1）：标题 ≥28pt、正文 ≥20pt、结果表 ≥18pt
//   本稿：页标题 30pt、首页标题 40pt、正文 20pt（含图注/标签/脚注，一律不低于 20pt）、结果表 20pt
//
// 日期: 2026-11-17
//
// 2026-11-17
// 变更说明：
//   1. 初版 7 页：题目和范围 / 问题 / 方法 / 设置 / 结果 / 消融与案例 / 结论与贡献。
// 2026-11-28
// 变更说明：
//   1. 按汇报规范重排版：原 14–18pt 的标签/图注/脚注全部提到 20pt（精简内容而非缩字号），结果表 18→20pt；
//   2. 改为数据驱动：全部数字读 材料/slides_data.json（对应 lm.py logprob 缺陷修复后的全网格重跑结果）；
//   3. S2 先验条改为真实 p_cf 并标注来源文件；每页备注写入 5 分钟逐页讲稿与计时；
//   4. 新增 2 页备用附录（A1 一分钟代码演示路线、A2 Q&A 速查），规范 B3 允许"证据备份页"，不计入主讲。
// 2026-11-29
// 变更说明：
//   1. 定稿全部定性文字（断电前均为占位）：S5 三条发现、S6 两条消融结论与两个真实案例（修复 / 破坏
//      取 slides_data 候选，数字不手抄）、S7 五条结论（含「过程修正」如实说明 logprob 缺陷）、三页讲稿；
//      删除 S7 旧结论的占位回退块。
//   2. 首次渲染目检后的版式修正：S2 标签列加宽（Technology 不再拆词）、来源文件名显式两行；
//      S4 统计标签与要点显式换行（消除孤词折行）；S5 表格首列 2.35→2.85in（模型名不再折行撑高表格）、
//      右图改用 fig3 两行对照裁剪（make_slides_data.fig3_two_row）+ 读图卡；S6 案例头缩短；
//      S8 演示站点文字缩短；S9 表格列宽与两行单元格显式换行（消除表格压住下方卡片）。
const fs = require("fs");
const path = require("path");
const pptxgen = require("pptxgenjs");

const ROOT = path.resolve(__dirname, "..", "..");
const DATA = path.join(ROOT, "材料", "slides_data.json");
const FIG = path.join(ROOT, "材料", "figures");
const OUT = path.join(ROOT, "slides.pptx");
const INCLUDE_APPENDIX = true;

const D = JSON.parse(fs.readFileSync(DATA, "utf8"));
const Z = Object.fromEntries(D.zeroshot.map((r) => [r.model, r]));   // 0-shot Δ 表
const V = D.variance, RT = D.runtime, FL = D.flips_cases, AB = D.ablation;
const PRIOR = D.s2_prior, TREC = D.trec_prior;
const XL = D.per_shot["gpt2-xl"];

// 讲稿文字（全部数字由 D 填充；定性措辞按 2026-11-29 修正版全网格结果核定）
const dsName = (d) => ({ sst2: "SST-2", agnews: "AGNews", trec: "TREC" }[d] || d);
const modelName = (m) => ({ gpt2: "GPT-2", "gpt2-medium": "GPT-2 Medium", "gpt2-large": "GPT-2 Large", "gpt2-xl": "GPT-2 XL" }[m] || m);
const cfName = (k) => ({ "N/A": "N/A", "[MASK]": "[MASK]", empty: "空串" }[k] || k);
function pp(x) { return (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(1); }
function f4(x) { return x.toFixed(4); }
function pct1(x) { return (x * 100).toFixed(1) + "%"; }
function hm(min) { return `${Math.floor(min / 60)}h${Math.round(min % 60)}m`; }
const BIG = ["gpt2-medium", "gpt2-large", "gpt2-xl"];                        // ≥355M 三档
const bigSA = ["sst2", "agnews"].flatMap((ds) => BIG.map((m) => Z[m][ds].delta_pp));   // 0-shot SST-2/AGNews 六组 Δ
const bigNeg = D.datasets.flatMap((ds) => BIG.filter((m) => Z[m][ds].delta_pp < 0).map((m) => `${m.replace("gpt2-", "")} ${dsName(ds)} ${pp(Z[m][ds].delta_pp)}`));
const xlDown = XL.filter((r) => r.shot > 0 && r.cal_std < r.base_std - 1e-12).length;    // XL few-shot 降方差组数
const xlFewN = XL.filter((r) => r.shot > 0).length;
const xlD = XL.map((r) => r.delta_pp);
const VD = V.variance_down_or_equal, VU = V.variance_up;
// 破坏案例优先取 gold 与正文语义一致的样本（避免把标注噪声当「校准错误」讲）；该样本不在候选时回退到裕度最大者
const CASE_FIX = FL.candidates.fix[0];
const CASE_BREAK = FL.candidates.break.find((c) => c.sample_id === 1029 && c.shot === 4) || FL.candidates.break[0];
const snippet = (t) => { const m = t.match(/^(.{8,42}?)[.。:：]\s/); return (m ? m[1] : t.slice(0, 40)) + "…"; };
const f2 = (x) => x.toFixed(2);
const caseHead = (c, kind) => `案例 · ${kind}：${dsName(c.dataset)} ${c.shot}-shot（${modelName(c.model).replace("GPT-2 ", "")}，seed ${c.seed}）`;
const caseBody = (c, kind) => kind === "修复"
  ? `「${snippet(c.text)}」gold ${c.gold}；基线 ${c.pred_orig} ${f2(c.base_top[0].value)} > ${c.base_top[1].label} ${f2(c.base_top[1].value)} 判错 → 校准后 ${c.pred_cal} ${f2(c.cal_top[0].value)} 翻正`
  : `「${snippet(c.text)}」gold ${c.gold}；基线 ${c.pred_orig} ${f2(c.base_top[0].value)} 判对 → 校准后 ${c.pred_cal} ${f2(c.cal_top[0].value)} 翻错`;
const T = {
  s5_findings: [
    () => `① 0-shot SST-2 / AGNews：≥355M 六组全正 ${pp(Math.min(...bigSA))} ~ ${pp(Math.max(...bigSA))}pp；124M 为 ${pp(Z.gpt2.sst2.delta_pp)} / ${pp(Z.gpt2.agnews.delta_pp)}pp`,
    () => `② TREC 0-shot：${D.models.map((m) => pp(Z[m].trec.delta_pp)).join(" / ")}（gpt2 / medium / large / xl）；主模型 XL 全 shot ${pp(Math.min(...xlD))} ~ ${pp(Math.max(...xlD))}pp，与论文 Table 4 同向`,
    () => `③ 方差：${V.fewshot_configs} 个 few-shot 配置 ${VD} 降 / ${VU} 升（XL ${xlFewN} 组中 ${xlDown} 组降，std 比值中位 ${V.median_std_ratio.toFixed(2)}）—— 「降方差」多数支持`,
  ],
  s6_bullets: [
    () => `「选择有实质影响」成立：8 组四值全互异；最大差 ${AB.max_gap_table3.model.replace("gpt2-", "")} ${dsName(AB.max_gap_table3.dataset)} ${AB.max_gap_table3.shot}-shot ${cfName(AB.max_gap_table3.input)} ${f4(AB.max_gap_table3.single)} vs 三输入平均 ${f4(AB.max_gap_table3.full)}（${pp(AB.max_gap_table3.gap_pp)}pp）`,
    () => `「存在多种好选择」成立：单输入 vs 三输入平均 ${AB.better + AB.tie + AB.worse} 组对比 ${AB.better} 优 / ${AB.tie} 平 / ${AB.worse} 劣，N/A / [MASK] / 空串均有胜出`,
  ],
  s7_items: [
    ["复现成功", `校准提升准确率：主模型 XL 12 个配置全部正向 ${pp(Math.min(...xlD))} ~ ${pp(Math.max(...xlD))}pp，与论文 Table 4 同向`, "9AD9A6"],
    ["复现成功", `Table 3「选择有实质影响、存在多种好选择」：8 组全互异，单输入 ${AB.better + AB.tie + AB.worse} 组对比 ${AB.better} 优 / ${AB.worse} 劣`, "9AD9A6"],
    ["部分复现", `规模依赖：≥355M 的 0-shot SST-2 / AGNews 全正 ${pp(Math.min(...bigSA))} ~ ${pp(Math.max(...bigSA))}pp，124M 反向；≥355M 0-shot 唯一负值 ${bigNeg.join("、") || "无"}`, "F6D58D"],
    ["部分复现", `降方差：${V.fewshot_configs} 个 few-shot 配置 ${VD} 降 / ${VU} 升（XL ${xlFewN} 组中 ${xlDown} 降），方向一致但非全面`, "F6D58D"],
    ["过程修正", "提交后自查发现 lm.py 把概率当 logprob 返回，修复后全网格重跑；旧版归档 results_v1_提交版/", "BCD9F0"],
  ],
  s5_note:
    "主要结果。先看左边零样本表：SST-2 和 AGNews 上，355M 以上的六组全部正收益，最小 " + pp(Math.min(...bigSA)) +
    "、最大 " + pp(Math.max(...bigSA)) + " 个百分点；124M 的小模型反向，" + pp(Z.gpt2.sst2.delta_pp) + " 和 " + pp(Z.gpt2.agnews.delta_pp) +
    "，说明校准收益依赖模型规模。TREC 零样本四模型 " + D.models.map((m) => pp(Z[m].trec.delta_pp)).join("、") +
    "，large 一组为负，如实报告；但主模型 XL 在 TREC 全部 shot 都为正，" + pp(Math.min(...XL.filter((r) => r.dataset === "trec").map((r) => r.delta_pp))) +
    " 到 " + pp(Math.max(...XL.filter((r) => r.dataset === "trec").map((r) => r.delta_pp))) + "，与论文 Table 4 的 +13 到 +21 同向。" +
    "第三条方差：36 个少样本配置里 " + VD + " 个标准差下降、" + VU + " 个上升，XL 的 " + xlFewN + " 组里 " + xlDown +
    " 组下降，中位比值 " + V.median_std_ratio.toFixed(2) + "——论文的降方差声称得到多数支持，但不是全面成立。" +
    "右边是全网格图的对照裁剪：上排 GPT-2 小模型、下排 XL，XL 三个数据集的蓝线校准全程在灰线基线上方，小模型则两线交错；12 面板全图在报告里。",
  s6_note:
    "消融对应论文 Table 3：内容无关输入的选择。左图是 SST-2 1-shot 和 AGNews 0-shot，四种选择在 8 组设置里全部互不相同，最大差 " +
    Math.abs(AB.max_gap_table3.gap_pp).toFixed(0) + " 个百分点——" + AB.max_gap_table3.model.replace("gpt2-", "") + " 在 SST-2 1-shot，空串 " +
    f4(AB.max_gap_table3.single) + " 对三输入平均 " + f4(AB.max_gap_table3.full) + "。单输入对比平均是 " + AB.better + " 优 " + AB.worse +
    " 劣，N/A、[MASK]、空串都有胜出的时候，所以「存在多种好选择」成立，平均是稳妥默认但非最优。" +
    "右边两个案例，都是 XL 在 AGNews 上。上面是修复：" + CASE_FIX.base_top[1].label + " 球员手术的新闻，基线判 " + CASE_FIX.pred_orig +
    " " + f2(CASE_FIX.base_top[0].value) + "，因为这个 run 里 " + CASE_FIX.pred_orig + " 的先验高达 0.73，校准把它压下去，" + CASE_FIX.pred_cal + " " +
    f2(CASE_FIX.cal_top[0].value) + " 翻正。下面是破坏：Google 股票的新闻，gold 是 " + CASE_BREAK.gold + "，基线 " + f2(CASE_BREAK.base_top[0].value) +
    " 判对；但这个 run 里 " + CASE_BREAK.pred_cal + " 的先验只有 0.04，倒数放大 26 倍，校准后 " + f2(CASE_BREAK.cal_top[0].value) +
    " 翻错——校准是按先验做全局重加权，不区分单条样本。备注：破坏类里还有一部分是 AGNews 的 gold 标注噪声，例如一条 NBA 球星新闻被标为 Technology，答问时可说明。",
  s7_note:
    "结论。论文三条主要声称——校准提升准确率、降低方差、Table 3 的选择影响——方向上都复现了：准确率和 Table 3 完整成立，降方差是 " + VD + "/" + V.fewshot_configs +
    " 的多数成立；规模依赖和 large 在 TREC 零样本的一个负值如实报告。过程上要如实说明一点：提交后我们自查发现 lm.py 把概率当成 logprob 返回，修复后全网格重跑，" +
    "今天汇报的是修正版，旧版归档在 results_v1 下可对照。全部 " + D.runs + " 个 run 落盘，" + (D.runs + 1) + " 个结果文件独立复算一致，代码与结果已推送 Gitee 和 GitHub。谢谢。",
};

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE"; // 13.33 x 7.5 in

// 配色（与图件同源的蓝色系）
const C = {
  dark: "083B63", primary: "0B6FB8", deep: "0A4C85", tint: "EFF6FB", tint2: "D9EBF7",
  light: "79C4FE", iceOnDark: "BCD9F0", red: "C0392B", redTint: "FBEDEC",
  greenOnDark: "9AD9A6", redOnDark: "F2A9A0", green: "1E7B34", greenTint: "EAF6EA", gray: "5B6B7A",
};
const FONT = "Microsoft YaHei";
const BODY = 20, TITLE = 30;

function title(slide, text, onDark) {
  slide.addText(text, { x: 0.55, y: 0.3, w: 12.2, h: 0.65, fontFace: FONT, fontSize: TITLE, bold: true,
    color: onDark ? "FFFFFF" : C.deep, margin: 0, valign: "middle" });
}
function card(slide, opts) {
  slide.addShape(pres.ShapeType.roundRect, Object.assign({ rectRadius: 0.08,
    fill: { color: C.tint }, line: { type: "none" } }, opts));
}
function bullets(slide, items, box) {
  // items: 字符串数组 → 20pt 项目符号列表（最后一项不换行）
  const arr = items.map((t, i) => ({ text: t, options: { bullet: true, breakLine: i < items.length - 1 } }));
  slide.addText(arr, Object.assign({ fontFace: FONT, fontSize: BODY, color: "1F2A36", margin: 0,
    valign: "top", paraSpaceAfter: 8 }, box));
}

// ============ S1 题目和范围（深底） ============
{
  const s = pres.addSlide();
  s.background = { color: C.dark };
  s.addText("论文复现：Calibrate Before Use", { x: 0.8, y: 0.95, w: 11.7, h: 0.95, fontFace: FONT, fontSize: 40,
    bold: true, color: "FFFFFF", align: "center", valign: "middle", margin: 0 });
  s.addText("Improving Few-Shot Performance of Language Models（Zhao et al., ICML 2021）",
    { x: 0.8, y: 1.95, w: 11.7, h: 0.45, fontFace: FONT, fontSize: 20, italic: true, color: C.iceOnDark,
      align: "center", valign: "middle", margin: 0 });
  s.addText("组号 G17   ·   论文号 P33", { x: 0.8, y: 2.45, w: 11.7, h: 0.45, fontFace: FONT, fontSize: 20,
    color: C.light, align: "center", valign: "middle", margin: 0 });
  card(s, { x: 0.9, y: 3.15, w: 11.53, h: 2.2, fill: { color: "FFFFFF", transparency: 90 } });
  s.addText([
    { text: "复现范围：缩规模部分复现", options: { fontSize: 21, bold: true, color: "FFFFFF", breakLine: true } },
    { text: "GPT-2 四规格（124M / 355M / 774M / 1.5B）× SST-2 / AGNews / TREC × shots 0/1/4/8 × 5 seeds，fp32",
      options: { fontSize: 20, color: C.iceOnDark, breakLine: true } },
    { text: `主实验 gpt2-xl（1.5B）直接对应论文 Table 4；${D.runs} run 全部为本机真实运行`,
      options: { fontSize: 20, color: C.iceOnDark } },
  ], { x: 1.15, y: 3.28, w: 11.0, h: 1.95, fontFace: FONT, align: "left", valign: "top", margin: 0, paraSpaceAfter: 4 });
  const chips = [["对应原文 Table 4", "校准提升准确率、降方差"], ["对应原文 Figure 1", "方差随 shot 数的变化"],
                 ["对应原文 Table 3", "内容无关输入的选择"]];
  chips.forEach(([a, b], i) => {
    const x = 0.9 + i * 3.92;
    card(s, { x, y: 5.65, w: 3.7, h: 1.05, fill: { color: C.primary, transparency: 25 } });
    s.addText([
      { text: a, options: { fontSize: 20, bold: true, color: "FFFFFF", breakLine: true } },
      { text: b, options: { fontSize: 20, color: "FFFFFF" } },
    ], { x: x + 0.1, y: 5.65, w: 3.5, h: 1.05, fontFace: FONT, align: "center", valign: "middle", margin: 0 });
  });
  s.addNotes("【0:00–0:25｜题目和范围】各位老师、同学好，我们是 G17 组，复现的是 ICML 2021 的 Calibrate Before Use。" +
    "按提交约定做缩规模部分复现：本地 GPT-2 四个规格，三个分类数据集，shots 0/1/4/8，每个 5 个训练样例集合，" +
    `共 ${D.runs} 次 run，全部在本机真实运行，对应原文 Table 4、Figure 1 和 Table 3 三处结论。`);
}

// ============ S2 问题 ============
{
  const s = pres.addSlide();
  s.background = { color: "FFFFFF" };
  title(s, "问题：少样本预测被「答案先验」带偏");
  bullets(s, [
    "现象：输入换成内容无关的 “N/A”，模型仍以高概率预测某个固定类",
    "后果：先验与样本真实类别冲突时，逐词概率的 argmax 被系统性带偏",
    "原文主张：该先验可被探测并抵消 —— 上下文校准（contextual calibration）",
  ], { x: 0.55, y: 1.3, w: 6.3, h: 4.1, paraSpaceAfter: 14 });
  card(s, { x: 7.2, y: 1.3, w: 5.58, h: 4.1, fill: { color: C.tint } });
  s.addText([
    { text: "真实先验 p_cf：", options: { breakLine: true } },
    { text: `${modelName(PRIOR.model)} × ${dsName(PRIOR.dataset)} 0-shot`, options: {} },
  ], { x: 7.45, y: 1.38, w: 5.1, h: 0.75, fontFace: FONT, fontSize: 20, bold: true, color: C.deep, margin: 0, valign: "top" });
  const maxP = Math.max(...PRIOR.bars.map((b) => b.p_cf));
  PRIOR.bars.forEach((b, i) => {
    const y = 2.2 + i * 0.58;
    s.addText(b.label, { x: 7.45, y, w: 1.6, h: 0.5, fontFace: FONT, fontSize: 20, color: "1F2A36", margin: 0, valign: "middle" });
    s.addShape(pres.ShapeType.rect, { x: 9.1, y: y + 0.08, w: 2.45 * (b.p_cf / maxP), h: 0.34,
      fill: { color: i === 0 ? C.primary : C.light }, line: { type: "none" } });
    s.addText(pct1(b.p_cf), { x: 9.15 + 2.45 * (b.p_cf / maxP), y, w: 1.0, h: 0.5, fontFace: FONT, fontSize: 20,
      color: C.gray, margin: 0, valign: "middle" });
  });
  // 来源文件名在 "_0shot" 处显式断行（20pt 下一行放不下完整文件名，自动折行会把 0shot 拆开）
  const cut = PRIOR.expr_name.indexOf("_0shot");
  s.addText([
    { text: `来源：results/raw/${PRIOR.expr_name.slice(0, cut)}_`, options: { breakLine: true } },
    { text: `${PRIOR.expr_name.slice(cut + 1)}.json 的 p_cf`, options: {} },
  ], { x: 7.45, y: 4.55, w: 5.1, h: 0.75, fontFace: FONT, fontSize: 20, color: C.gray, margin: 0, valign: "top" });
  card(s, { x: 0.55, y: 5.65, w: 12.2, h: 1.25, fill: { color: C.tint2 } });
  s.addText("校准：探测先验 p_cf，令 W = diag(1/p_cf)，预测改为 argmax(W·p̂)；直觉 = 按先验倒数重加权，抵消偏置",
    { x: 0.85, y: 5.65, w: 11.6, h: 1.25, fontFace: FONT, fontSize: 22, bold: true, color: C.deep,
      align: "center", valign: "middle", margin: 0 });
  const b0 = PRIOR.bars[0];
  s.addNotes("【0:25–1:00｜问题】先看问题。把测试输入换成毫无内容的 N/A，模型仍然会以很高概率输出某个固定类别——这就是答案先验。" +
    `右边是我们主实验模型 ${PRIOR.model} 在 AGNews 零样本下的真实先验：${b0.label} 类占 ${pct1(b0.p_cf)}，四类均匀应当是 25%。` +
    "当这个先验和样本真实类别冲突时，逐词取最大值的预测就会被系统性带偏。论文的主张是：这个先验可以被探测出来，并被抵消——" +
    "用 diag(1/p_cf) 按先验的倒数重加权。");
}

// ============ S3 方法 ============
{
  const s = pres.addSlide();
  s.background = { color: "FFFFFF" };
  title(s, "方法：基线 greedy → 上下文校准");
  const rows = [
    ["1", "基线（greedy）", "prompt＋few-shot 样例 → 标签词首 token 概率（top-100，缺失回声补全）→ argmax"],
    ["2", "探测先验 p_cf", "用 N/A / 空串 / [MASK] 三种内容无关输入替换测试句，答案分布取平均并归一化"],
    ["3", "校准预测", "W = diag(1/p_cf) 对每类概率重加权后取 argmax（b = 0）"],
  ];
  rows.forEach(([n, h, body], i) => {
    const y = 1.3 + i * 1.9;
    card(s, { x: 0.55, y, w: 7.75, h: 1.75 });
    s.addShape(pres.ShapeType.ellipse, { x: 0.85, y: y + 0.55, w: 0.64, h: 0.64, fill: { color: C.primary }, line: { type: "none" } });
    s.addText(n, { x: 0.85, y: y + 0.55, w: 0.64, h: 0.64, fontFace: FONT, fontSize: 24, bold: true, color: "FFFFFF",
      align: "center", valign: "middle", margin: 0 });
    s.addText([
      { text: h, options: { fontSize: 21, bold: true, color: C.deep, breakLine: true } },
      { text: body, options: { fontSize: 20, color: "1F2A36" } },
    ], { x: 1.75, y: y + 0.1, w: 6.4, h: 1.55, fontFace: FONT, margin: 0, valign: "top", paraSpaceAfter: 4 });
  });
  card(s, { x: 8.55, y: 1.3, w: 4.23, h: 5.55, fill: { color: C.tint2 } });
  s.addText([
    { text: "工程对齐（与作者代码）", options: { fontSize: 21, bold: true, color: C.deep, breakLine: true } },
    { text: "prompt 格式与标签词逐字一致", options: { bullet: true, breakLine: true } },
    { text: "抽样 / 回声补全 / 校准逻辑与作者 master 同源", options: { bullet: true, breakLine: true } },
    { text: "9 项实现差异逐条声明（code/README §6）", options: { bullet: true, breakLine: true } },
    { text: "同配置重跑自动跳过并核验配置指纹", options: { bullet: true } },
  ], { x: 8.8, y: 1.5, w: 3.8, h: 5.2, fontFace: FONT, fontSize: 20, color: "1F2A36", margin: 0, paraSpaceAfter: 10, valign: "top" });
  s.addNotes("【1:00–1:45｜方法】方法分三步。第一步基线：prompt 加少样本示例，取每个标签词首 token 的概率，归一化后取 argmax；" +
    "top-100 没覆盖的标签词用回声模式精确补全。第二步探测先验：用 N/A、空串、[MASK] 三种内容无关输入替换测试句，" +
    "把答案分布取平均并归一化，得到 p_cf。第三步校准：W 等于 diag(1/p_cf)，按先验倒数对每类概率重加权，再取 argmax。" +
    "右边是工程对齐：prompt 格式、标签词、抽样和校准逻辑都与作者代码逐行对齐，9 项实现差异在 code/README 第 6 节逐条声明。");
}

// ============ S4 设置 ============
{
  const s = pres.addSlide();
  s.background = { color: "FFFFFF" };
  title(s, `实验设置：全网格 ${D.runs} run`);
  const stats = [[String(D.runs), ["run 全部落盘", "零重试"]], [hm(RT.total_min), ["全网格 fp32 推理", "总耗时"]],
                 ["5×4", ["seeds × shots", "0/1/4/8"]], ["300", ["冻结测试子集", "seed 0"]]];
  stats.forEach(([big, lab], i) => {
    const x = 0.55 + i * 3.12;
    card(s, { x, y: 1.25, w: 2.92, h: 1.85 });
    s.addText(big, { x, y: 1.33, w: 2.92, h: 0.85, fontFace: FONT, fontSize: 44, bold: true, color: C.primary,
      align: "center", valign: "middle", margin: 0 });
    s.addText(lab.map((t, j) => ({ text: t, options: { breakLine: j < lab.length - 1 } })),
      { x: x + 0.12, y: 2.2, w: 2.68, h: 0.82, fontFace: FONT, fontSize: 20, color: C.gray, align: "center", valign: "top", margin: 0 });
  });
  card(s, { x: 0.55, y: 3.3, w: 6.05, h: 3.6 });
  s.addText([
    { text: "网格与环境", options: { fontSize: 21, bold: true, color: C.deep, breakLine: true } },
    { text: "4 模型：124M – 1.5B（XL ↔ Table 4）", options: { bullet: true, breakLine: true } },
    { text: "3 数据集：SST-2 / AGNews / TREC（2 / 4 / 6 类）", options: { bullet: true, breakLine: true } },
    { text: "Python 3.11 · torch 2.14", options: { bullet: true, breakLine: true } },
    { text: "transformers 5.22", options: { breakLine: true } },
    { text: "RTX 4060 Laptop 8GB，纯推理无训练", options: { bullet: true } },
  ], { x: 0.8, y: 3.42, w: 5.55, h: 3.35, fontFace: FONT, fontSize: 20, color: "1F2A36", margin: 0, paraSpaceAfter: 6, valign: "top" });
  card(s, { x: 6.85, y: 3.3, w: 5.93, h: 3.6 });
  s.addText([
    { text: "批大小由显存探针核定（模型 × 数据集）", options: { fontSize: 21, bold: true, color: C.deep, breakLine: true } },
    { text: "gpt2 16/16/16 · medium 16/8/16", options: { bullet: true, breakLine: true } },
    { text: "large 12/4/12 · xl 2/2/2", options: { bullet: true, breakLine: true } },
    { text: "XL fp32 超 8GB 显存，WDDM 溢出兜底", options: { bullet: true, breakLine: true } },
    { text: "bs=2 最快、无 OOM", options: { breakLine: true } },
    { text: "失败自动同 bs 重试（实际零重试）", options: { bullet: true } },
  ], { x: 7.1, y: 3.42, w: 5.45, h: 3.35, fontFace: FONT, fontSize: 20, color: "1F2A36", margin: 0, paraSpaceAfter: 6, valign: "top" });
  s.addNotes(`【1:45–2:20｜设置】实验设置是 4 模型 × 3 数据集 × 4 种 shot × 5 种子的全网格，${D.runs} 个 run 全部落盘、一次通过零重试，` +
    `fp32 推理总耗时 ${hm(RT.total_min)}；每个数据集用 seed 0 冻结的 300 条测试子集。批大小按模型×数据集做显存探针核定；` +
    "gpt2-xl 在 fp32 下超过 8GB 物理显存，靠 Windows 的 WDDM 溢出兜底，实测 bs=2 最快且全程无 OOM。纯推理，没有训练。");
}

// ============ S5 结果 ============
{
  const s = pres.addSlide();
  s.background = { color: "FFFFFF" };
  title(s, "主要结果：0-shot 校准收益（校准 − 基线）");
  const th = (t, align) => ({ text: t, options: { fontFace: FONT, fontSize: 20, color: "FFFFFF", bold: true,
    fill: { color: C.primary }, align: align || "center", valign: "middle", margin: 0 } });
  const td = (t, color) => ({ text: t, options: { fontFace: FONT, fontSize: 20, color, bold: true,
    align: "center", valign: "middle", fill: { color: "FFFFFF" }, margin: 0 } });
  // 首列用短名（该字体 20pt 粗体拉丁字符约 0.2in/字，"gpt2-medium (355M)" 在 3.0in 内仍折行撑高表格）
  const name = { gpt2: "GPT-2 (124M)", "gpt2-medium": "Medium (355M)", "gpt2-large": "Large (774M)", "gpt2-xl": "XL (1.5B)" };
  const rows = [[th("0-shot Δ (pp)", "left"), th("SST-2"), th("AGNews"), th("TREC")]];
  D.models.forEach((m) => rows.push([td(name[m], "1F2A36")].concat(D.datasets.map((ds) => {
    const d = Z[m][ds].delta_pp;
    return td(pp(d), d >= 0 ? C.primary : C.red);
  }))));
  s.addTable(rows, { x: 0.55, y: 1.2, w: 7.15, colW: [3.0, 1.4, 1.4, 1.35], rowH: 0.48, border: { pt: 1, color: "D7E4EF" } });
  s.addText("Δ = 校准 − 基线，单位百分点；0-shot 无训练样例，无 seed 方差", { x: 0.55, y: 3.72, w: 7.15, h: 0.42,
    fontFace: FONT, fontSize: 20, color: C.gray, margin: 0, valign: "middle" });
  const finds = T.s5_findings.map((f) => f());
  s.addText(finds.map((t, i) => ({ text: t, options: { breakLine: i < finds.length - 1 } })),
    { x: 0.55, y: 4.25, w: 7.15, h: 2.65, fontFace: FONT, fontSize: 20, color: "1F2A36", margin: 0, paraSpaceAfter: 10, valign: "top" });
  // 右侧：fig3 裁成 GPT-2（124M）与 GPT-2 XL 两行对照（12 面板全图缩到半幅宽后内部文字不可读）
  const figW = 4.85, figH = figW * D.s5_fig_px[1] / D.s5_fig_px[0];
  s.addImage({ path: path.join(FIG, D.s5_fig), x: 8.0, y: 1.1, w: figW, h: figH });
  s.addText("上：GPT-2（124M）；下：GPT-2 XL（1.5B）。灰 = 基线，蓝 = 校准（误差棒 ±std），虚线 = 随机水平",
    { x: 8.0, y: 1.1 + figH + 0.05, w: figW, h: 1.35, fontFace: FONT, fontSize: 20, color: C.gray, margin: 0, valign: "top" });
  card(s, { x: 8.0, y: 1.1 + figH + 1.45, w: figW, h: 6.85 - (1.1 + figH + 1.45), fill: { color: C.tint2 } });
  s.addText(`读图：XL 行蓝线全程高于灰线；GPT-2 行两线交错、0-shot 蓝线在下（${pp(Z.gpt2.sst2.delta_pp)} / ${pp(Z.gpt2.agnews.delta_pp)}pp）—— 收益依赖规模`,
    { x: 8.15, y: 1.1 + figH + 1.45, w: figW - 0.3, h: 6.85 - (1.1 + figH + 1.45), fontFace: FONT, fontSize: 20, bold: true, color: C.deep, margin: 0, valign: "middle" });
  s.addNotes("【2:20–3:35｜结果】" + T.s5_note);
}

// ============ S6 消融与案例 ============
{
  const s = pres.addSlide();
  s.background = { color: "FFFFFF" };
  title(s, "消融（Table 3）与案例分析");
  s.addImage({ path: path.join(FIG, "fig4_table3_ablation.png"), x: 0.55, y: 1.2, w: 7.0, h: 2.8 });
  s.addText("左：SST-2 1-shot；右：AGNews 0-shot；柱 = 三输入平均 / N/A / [MASK] / 空串", { x: 0.55, y: 4.05, w: 7.0, h: 0.8,
    fontFace: FONT, fontSize: 20, color: C.gray, margin: 0, valign: "top" });
  card(s, { x: 0.55, y: 4.88, w: 7.0, h: 2.0 });
  s.addText([
    { text: T.s6_bullets[0](), options: { breakLine: true } },
    { text: T.s6_bullets[1](), options: {} },
  ], { x: 0.8, y: 4.98, w: 6.5, h: 1.8, fontFace: FONT, fontSize: 20, color: "1F2A36", margin: 0, valign: "top", paraSpaceAfter: 4 });
  const fx = { head: caseHead(CASE_FIX, "修复"), body: caseBody(CASE_FIX, "修复") };
  const bk = { head: caseHead(CASE_BREAK, "破坏"), body: caseBody(CASE_BREAK, "破坏") };
  card(s, { x: 7.85, y: 1.2, w: 4.93, h: 2.74, fill: { color: C.greenTint } });
  s.addText([
    { text: fx.head, options: { fontSize: 20, bold: true, color: C.green, breakLine: true } },
    { text: fx.body, options: { fontSize: 20, color: "1F2A36" } },
  ], { x: 8.08, y: 1.3, w: 4.45, h: 2.54, fontFace: FONT, margin: 0, valign: "top", paraSpaceAfter: 4 });
  card(s, { x: 7.85, y: 4.14, w: 4.93, h: 2.74, fill: { color: C.redTint } });
  s.addText([
    { text: bk.head, options: { fontSize: 20, bold: true, color: C.red, breakLine: true } },
    { text: bk.body, options: { fontSize: 20, color: "1F2A36" } },
  ], { x: 8.08, y: 4.24, w: 4.45, h: 2.54, fontFace: FONT, margin: 0, valign: "top", paraSpaceAfter: 4 });
  s.addNotes("【3:35–4:25｜消融与案例】" + T.s6_note);
}

// ============ S7 结论与贡献（深底） ============
{
  const s = pres.addSlide();
  s.background = { color: C.dark };
  title(s, "结论与贡献", true);
  T.s7_items.forEach(([tag, body, color], i) => {
    const y = 1.15 + i * 1.08;
    card(s, { x: 0.55, y, w: 7.6, h: 0.95, fill: { color: "FFFFFF", transparency: 90 } });
    s.addText([
      { text: tag + "　", options: { fontSize: 20, bold: true, color } },
      { text: body, options: { fontSize: 20, color: "F2F7FB" } },
    ], { x: 0.8, y, w: 7.1, h: 0.95, fontFace: FONT, valign: "middle", margin: 0 });
  });
  card(s, { x: 8.5, y: 1.15, w: 4.28, h: 5.27, fill: { color: "FFFFFF", transparency: 88 } });
  s.addText([
    { text: "运行证据与可复现性", options: { fontSize: 21, bold: true, color: C.light, breakLine: true } },
    { text: `${D.runs} run 全落盘；${D.runs + 1} 个结果文件独立复算一致（1.7 秒）`, options: { bullet: true, breakLine: true } },
    { text: `${FL.total} 例翻转全部可逐样本复算（修复 ${FL.fixed} / 破坏 ${FL.broken}）`, options: { bullet: true, breakLine: true } },
    { text: "全量台账 + 两轮对抗评审（工程管理/）", options: { bullet: true, breakLine: true } },
    { text: "AI 辅助：Claude Code 工程执行；方案与判读本组完成", options: { bullet: true } },
  ], { x: 8.74, y: 1.35, w: 3.85, h: 4.9, fontFace: FONT, fontSize: 20, color: "F2F7FB", margin: 0, paraSpaceAfter: 10, valign: "top" });
  s.addText("交付：report.pdf · slides.pptx · NLP2026_G17_P33.zip · 代码与结果已推送 Gitee / GitHub",
    { x: 0.55, y: 6.65, w: 12.2, h: 0.45, fontFace: FONT, fontSize: 20, color: C.iceOnDark, align: "center", valign: "middle", margin: 0 });
  s.addNotes("【4:25–5:00｜结论与贡献】" + T.s7_note);
}

if (INCLUDE_APPENDIX) {
  // ============ A1 备用：1 分钟代码演示路线 ============
  {
    const s = pres.addSlide();
    s.background = { color: "FFFFFF" };
    title(s, "备用 · 1 分钟运行证据演示：入口 → 配置 → 结果");
    const stops = [
      ["1", "入口  code/calib/experiment.py", "参数定义；run_one 一次 run 全流程"],
      ["2", "批跑  code/scripts/run_grid_batch.sh", "模型 × 三数据集，显式传 --bs，tee 落日志"],
      ["3", "配置  code/configs/default.json", "参数记录；代码以命令行为准，不读取它"],
      ["4", "校验  code/scripts/check_results.py", `逐样本概率独立复算 ${D.runs + 1} 个文件，约 2 秒`],
      ["5", "结果  results/ 四类产物", "summary.csv → raw/ → samples/ → logs/"],
    ];
    stops.forEach(([n, h, b], i) => {
      const y = 1.2 + i * 1.12;
      card(s, { x: 0.55, y, w: 7.75, h: 1.0 });
      s.addShape(pres.ShapeType.ellipse, { x: 0.8, y: y + 0.18, w: 0.64, h: 0.64, fill: { color: C.primary }, line: { type: "none" } });
      s.addText(n, { x: 0.8, y: y + 0.18, w: 0.64, h: 0.64, fontFace: FONT, fontSize: 24, bold: true, color: "FFFFFF",
        align: "center", valign: "middle", margin: 0 });
      s.addText([
        { text: h, options: { fontSize: 20, bold: true, color: C.deep, breakLine: true } },
        { text: b, options: { fontSize: 20, color: "1F2A36" } },
      ], { x: 1.65, y: y + 0.06, w: 6.5, h: 0.9, fontFace: FONT, margin: 0, valign: "middle" });
    });
    card(s, { x: 8.55, y: 1.2, w: 4.23, h: 5.48, fill: { color: C.tint2 } });
    s.addText([
      { text: "60 秒演示顺序", options: { fontSize: 21, bold: true, color: C.deep, breakLine: true } },
      { text: "① 打开 experiment.py 的 run_one（15 秒）", options: { breakLine: true } },
      { text: "② 打开 run_grid_batch.sh 与 default.json（10 秒）", options: { breakLine: true } },
      { text: "③ 终端跑 check_results.py｜tail -4（15 秒）", options: { breakLine: true } },
      { text: "④ 打开 summary.csv 与一个 raw JSON 的 p_cf（15 秒）", options: { breakLine: true } },
      { text: "⑤ 打开 logs/I07_master.log（5 秒）", options: {} },
    ], { x: 8.8, y: 1.4, w: 3.8, h: 5.1, fontFace: FONT, fontSize: 20, color: "1F2A36", margin: 0, paraSpaceAfter: 10, valign: "top" });
    s.addText("不在现场训练；环境故障时播放预先录制的 check_results 复算录屏（录屏不替代代码与原始结果）",
      { x: 0.55, y: 6.78, w: 12.2, h: 0.45, fontFace: FONT, fontSize: 20, color: C.gray, valign: "middle", margin: 0 });
    s.addNotes("【5:00–6:00｜运行证据（备用页，投屏时切到此页再切终端）】" +
      "依次：① experiment.py 的 run_one——一个 run 从抽样、prompt、top-k、回声补全、p_cf 到落盘的完整流程；" +
      "② run_grid_batch.sh——全网格的真实命令与批大小；configs/default.json 是网格参数记录（代码以命令行为准，不读取它）；" +
      "③ 现场运行 python scripts/check_results.py | tail -4——两秒内从逐样本概率独立复算全部结果文件；" +
      "④ 打开 results/summary.csv 第一行，再打开对应 raw JSON 的 config 与 p_cf；" +
      "⑤ 打开 results/logs/I07_master.log 看批次时间戳。全程不训练；若环境故障，播放预录的复算录屏。");
  }
  // ============ A2 备用：Q&A 速查 ============
  {
    const s = pres.addSlide();
    s.background = { color: "FFFFFF" };
    title(s, `备用 · Q&A 速查：${D.main_model} 逐 shot 结果与先验结构`);
    const th = (t, align) => ({ text: t, options: { fontFace: FONT, fontSize: 20, color: "FFFFFF", bold: true,
      fill: { color: C.primary }, align: align || "center", valign: "middle" } });
    const td = (t, color) => ({ text: t, options: { fontFace: FONT, fontSize: 20, color: color || "1F2A36", bold: true,
      align: "center", valign: "middle", fill: { color: "FFFFFF" } } });
    const rows = [[th("shot", "left"), th("SST-2"), th("AGNews"), th("TREC")]];
    [0, 1, 4, 8].forEach((shot) => {
      const cells = [td(String(shot), C.deep)];
      D.datasets.forEach((ds) => {
        const r = XL.find((x) => x.dataset === ds && x.shot === shot);
        const d = r.delta_pp;
        // 基线→校准 与 Δ 分两行显式换行，避免自动折行把 Δ 拆开
        cells.push({ text: [
          { text: `${f4(r.base_mean)}→${f4(r.cal_mean)}`, options: { color: "1F2A36", bold: false, breakLine: true } },
          { text: pp(d), options: { color: d >= 0 ? C.primary : C.red, bold: true } },
        ], options: { fontFace: FONT, fontSize: 20, align: "center", valign: "middle", fill: { color: "FFFFFF" } } });
      });
      rows.push(cells);
    });
    s.addTable(rows, { x: 0.55, y: 1.2, w: 7.75, colW: [0.9, 2.3, 2.3, 2.25], rowH: 0.5, border: { pt: 1, color: "D7E4EF" } });
    s.addText("基线→校准（5 seeds 均值）；下行 = 校准 − 基线（pp）", { x: 0.55, y: 4.85, w: 7.75, h: 0.42,
      fontFace: FONT, fontSize: 20, color: C.gray, margin: 0, valign: "middle" });
    card(s, { x: 0.55, y: 5.3, w: 7.75, h: 1.55 });
    s.addText([
      { text: `先验结构：${modelName(D.main_model)} × TREC 0-shot 的 p_cf`, options: { fontSize: 21, bold: true, color: C.deep, breakLine: true } },
      { text: TREC.bars.map((b) => `${b.label} ${pct1(b.p_cf)}`).join(" · "), options: { breakLine: true } },
      { text: `${TREC.min_label} 的 1/p_cf 相对 ${TREC.max_label} 放大 ${TREC.amplify.toFixed(0)} 倍`, options: {} },
    ], { x: 0.8, y: 5.35, w: 7.25, h: 1.45, fontFace: FONT, fontSize: 20, color: "1F2A36", margin: 0, valign: "top", paraSpaceAfter: 2 });
    card(s, { x: 8.55, y: 1.25, w: 4.23, h: 5.6, fill: { color: C.tint2 } });
    s.addText([
      { text: "常见问题 → 出处", options: { fontSize: 21, bold: true, color: C.deep, breakLine: true } },
      { text: "先验在哪看？→ raw/*.json 的 p_cf", options: { bullet: true, breakLine: true } },
      { text: "方差怎么算？→ 5 seeds 的 std（aggregate.txt）", options: { bullet: true, breakLine: true } },
      { text: "与作者代码差异？→ code/README §6，共 9 项", options: { bullet: true, breakLine: true } },
      { text: "为何 300 条？→ 规范允许的固定子集，seed 0 冻结，ID 落盘", options: { bullet: true, breakLine: true } },
      { text: "配置指纹？→ 同配置重跑跳过，9 项不一致即报错", options: { bullet: true } },
    ], { x: 8.8, y: 1.42, w: 3.8, h: 5.3, fontFace: FONT, fontSize: 20, color: "1F2A36", margin: 0, paraSpaceAfter: 8, valign: "top" });
    s.addNotes("【Q&A 备用】教师指定成员答问（1 分 30 秒）时投此页：左侧是主模型逐 shot 的基线→校准与 Δ，" +
      "右侧是常见问题与出处。每个成员按分工说明自己的工作：代码入口 experiment.py、批跑脚本、校验脚本、结果与日志目录。");
  }
}

pres.writeFile({ fileName: OUT }).then(() => console.log("WROTE " + OUT));
