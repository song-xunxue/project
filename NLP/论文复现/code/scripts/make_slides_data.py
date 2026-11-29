"""汇总幻灯片所需数字：从 results/ 直读生成 材料/slides_data.json（slides_gen.js 的唯一数据源）。

日期: 2026-11-28

2026-11-28
变更说明：
  1. 初版：0-shot Δ 表、XL 逐 shot 均值±std、升降方差计数、翻转三分类、总耗时、
     S2 真实先验 p_cf、Table 3 消融（四种内容无关输入）、两类案例（修复 / 破坏）；
     全部数字由本脚本从落盘结果计算，幻灯片不手抄。
2026-11-29
变更说明：
  1. 新增 fig3_two_row：把 fig3（4 模型行 x 3 数据集列）裁成 GPT-2（124M）与 GPT-2 XL（1.5B）
     两行对照图 材料/figures/fig3_slides_2row.png（从 PDF 面板边框自动定位行位置），
     供 S5 使用——12 面板全图缩到幻灯片半幅宽后内部文字不可读。
"""
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

CODE_DIR = Path(__file__).resolve().parent.parent   # code/
sys.path.insert(0, str(CODE_DIR))
from calib.data_utils import load_dataset  # noqa: E402  取测试池原文（案例展示用）

ROOT = CODE_DIR.parent                                  # 论文复现/
RESULTS = ROOT / "results"
OUT = ROOT / "材料" / "slides_data.json"
MODELS = ["gpt2", "gpt2-medium", "gpt2-large", "gpt2-xl"]
DATASETS = ["sst2", "agnews", "trec"]
MAIN_MODEL = "gpt2-xl"   # 主实验模型（对应论文 Table 4）


def load_runs():
    """读取全部正式 run（含 config、非 trial），按 (model, dataset, shot) 分组。"""
    runs = defaultdict(list)
    for p in sorted((RESULTS / "raw").glob("*.json")):
        r = json.loads(p.read_text(encoding="utf-8"))
        if "config" not in r:
            continue
        c = r["config"]
        runs[(c["model"], c["dataset"], c["num_shots"])].append({
            "expr_name": r["expr_name"], "seed": c["seed"], "bs": c["bs"],
            "base": r["accuracies"]["original"], "cal": r["accuracies"]["diagonal_W"],
            "elapsed": r["elapsed_seconds"], "p_cf": r["p_cf"], "num_flip": r["num_flip"],
            "label_dict": c["label_dict"],
        })
    for v in runs.values():
        v.sort(key=lambda x: x["seed"])
    return runs


def mean_std(xs):
    return float(np.mean(xs)), float(np.std(xs, ddof=1)) if len(xs) > 1 else 0.0


def zeroshot_table(runs):
    """0-shot：基线 / 校准 / Δ（百分点）。0-shot 无训练样例，5 个 seed 结果应完全相同，取 seed 均值并断言无方差。"""
    table = []
    for m in MODELS:
        row = {"model": m}
        for ds in DATASETS:
            v = runs[(m, ds, 0)]
            base = [x["base"] for x in v]
            cal = [x["cal"] for x in v]
            assert max(base) - min(base) < 1e-9 and max(cal) - min(cal) < 1e-9, f"0-shot 应无 seed 方差: {m} {ds}"
            row[ds] = {"base": base[0], "cal": cal[0], "delta_pp": (cal[0] - base[0]) * 100}
        table.append(row)
    return table


def per_shot_table(runs, model):
    """某模型逐 (数据集, shot) 的 均值±std（基线 / 校准）。"""
    out = []
    for ds in DATASETS:
        for shot in [0, 1, 4, 8]:
            v = runs[(model, ds, shot)]
            bm, bs = mean_std([x["base"] for x in v])
            cm, cs = mean_std([x["cal"] for x in v])
            out.append({"dataset": ds, "shot": shot, "seeds": len(v),
                        "base_mean": bm, "base_std": bs, "cal_mean": cm, "cal_std": cs,
                        "delta_pp": (cm - bm) * 100})
    return out


def variance_stats(runs):
    """few-shot（shot>0）配置中校准 std 高于基线 std 的个数与 std 比值中位数。"""
    up = 0
    ratios = []
    n = 0
    for (m, ds, shot), v in runs.items():
        if shot == 0:
            continue
        n += 1
        _, bstd = mean_std([x["base"] for x in v])
        _, cstd = mean_std([x["cal"] for x in v])
        up += int(cstd > bstd + 1e-12)
        ratios.append(cstd / bstd if bstd > 0 else (np.inf if cstd > 0 else 1.0))
    finite = [r for r in ratios if np.isfinite(r)]
    return {"fewshot_configs": n, "variance_up": up, "variance_down_or_equal": n - up,
            "median_std_ratio": float(np.median(finite)), "infinite_ratios": len(ratios) - len(finite)}


def runtime_stats(runs):
    per_model = {}
    for m in MODELS:
        per_model[m] = sum(x["elapsed"] for (mm, _, _), v in runs.items() if mm == m for x in v) / 60
    total = sum(per_model.values())
    return {"total_min": total, "per_model_min": per_model,
            "total_hm": f"{int(total // 60)}h{int(round(total % 60))}m"}


def flips_and_cases(runs):
    """扫描全部逐样本 CSV：翻转三分类计数；并为主模型挑选两类案例（校准修复 / 校准破坏）。
    案例得分统一为归一化到和为 1 的相对得分：基线 = p / sum(p)，校准 = (p/p_cf) / sum(p/p_cf)。"""
    total = fixed = broken = both_wrong = 0
    cand = {"fix": [], "break": []}
    pools = {}
    for (m, ds, shot), v in runs.items():
        if ds not in pools:
            pools[ds] = load_dataset(ds)[2]   # 测试池句子列表（sample_id 即下标）
        pool = pools[ds]
        for x in v:
            with open(RESULTS / "samples" / f"{x['expr_name']}.csv", encoding="utf-8") as f:
                rows = list(csv.DictReader(f))
            p_cf = np.array(x["p_cf"])
            names = [lst[0] for lst in x["label_dict"].values()]
            for r in rows:
                if r["pred_original"] == r["pred_calibrated"]:
                    continue
                total += 1
                gold, po, pc = int(r["gold"]), int(r["pred_original"]), int(r["pred_calibrated"])
                kind = "fix" if (po != gold and pc == gold) else ("break" if (po == gold and pc != gold) else "both")
                if kind == "fix":
                    fixed += 1
                elif kind == "break":
                    broken += 1
                else:
                    both_wrong += 1
                if m != MAIN_MODEL or kind == "both":
                    continue
                p = np.array(json.loads(r["probs"]), dtype=float)
                p_norm = p / p.sum()
                cal = p_norm / p_cf
                cal = cal / cal.sum()
                order = np.argsort(-cal)
                margin = float(cal[order[0]] - cal[order[1]])
                cand[kind].append({
                    "model": m, "dataset": ds, "shot": shot, "seed": x["seed"], "sample_id": int(r["sample_id"]),
                    "expr_name": x["expr_name"], "gold": names[gold], "pred_orig": names[po], "pred_cal": names[pc],
                    "text": pool[int(r["sample_id"])][:160],
                    "base_top": top2(p_norm, names), "cal_top": top2(cal, names), "margin": margin,
                })
    for k in cand:
        cand[k].sort(key=lambda c: -c["margin"])
    # 幻灯片案例：主模型上裕度最大的修复 / 破坏各 1 例，另给备选 4 例（写讲稿时按叙事挑选）
    return {"total": total, "fixed": fixed, "broken": broken, "both_wrong": both_wrong,
            "candidates": {k: v[:5] for k, v in cand.items()}}


def top2(vec, names):
    order = np.argsort(-vec)[:2]
    return [{"label": names[i], "value": float(vec[i])} for i in order]


def pc_f_bars(runs):
    """S2 用：主模型 × AGNews 0-shot 的真实先验 p_cf（seed0，0-shot 各 seed 相同）。"""
    x = runs[(MAIN_MODEL, "agnews", 0)][0]
    names = [lst[0] for lst in x["label_dict"].values()]
    return {"expr_name": x["expr_name"], "model": MAIN_MODEL, "dataset": "agnews",
            "bars": [{"label": n, "p_cf": float(p)} for n, p in zip(names, x["p_cf"])]}


def trec_prior(runs):
    """Q&A 备用：主模型 × TREC 0-shot 的先验结构（最大类 vs 最小类的 1/p_cf 放大倍数）。"""
    x = runs[(MAIN_MODEL, "trec", 0)][0]
    names = [lst[0] for lst in x["label_dict"].values()]
    p = np.array(x["p_cf"])
    i_max, i_min = int(np.argmax(p)), int(np.argmin(p))
    return {"expr_name": x["expr_name"], "bars": [{"label": n, "p_cf": float(q)} for n, q in zip(names, p)],
            "max_label": names[i_max], "min_label": names[i_min], "amplify": float(p[i_max] / p[i_min])}


def ablation_stats():
    """Table 3 消融：读 cf_ablation_summary.csv，按 (模型, 数据集, shot) 对四种取 seed 均值；
    优/平/劣只统计论文 Table 3 的 8 组设置（4 模型 × {SST-2 1-shot, AGNews 0-shot}），
    另对全部设置找最大差距；distinct = 四个 seed 均值不全相同。"""
    path = RESULTS / "cf_ablation" / "cf_ablation_summary.csv"
    rows = list(csv.DictReader(open(path, encoding="utf-8")))
    groups = defaultdict(list)
    for r in rows:
        groups[(r["model"], r["dataset"], int(r["shots"]))].append(r)
    table3_pairs = {("sst2", 1), ("agnews", 0)}
    settings = []
    better = tie = worse = 0
    max_gap = None
    max_gap_table3 = None
    distinct_table3 = 0
    for (m, ds, shot), v in sorted(groups.items()):
        full = float(np.mean([float(r["acc_diag_full"]) for r in v]))
        singles = {k: float(np.mean([float(r[f"acc_diag_{k}"]) for r in v])) for k in ["N/A", "[MASK]", "empty"]}
        distinct = len({round(x, 6) for x in [full] + list(singles.values())}) > 1
        in_table3 = (ds, shot) in table3_pairs
        if in_table3:
            distinct_table3 += int(distinct)
        for k, val in singles.items():
            gap_pp = (val - full) * 100
            if in_table3:
                if abs(gap_pp) < 1e-6:
                    tie += 1
                elif gap_pp > 0:
                    better += 1
                else:
                    worse += 1
            entry = {"model": m, "dataset": ds, "shot": shot, "input": k, "single": val, "full": full, "gap_pp": gap_pp}
            if max_gap is None or abs(gap_pp) > abs(max_gap["gap_pp"]):
                max_gap = entry
            if in_table3 and (max_gap_table3 is None or abs(gap_pp) > abs(max_gap_table3["gap_pp"])):
                max_gap_table3 = entry
        settings.append({"model": m, "dataset": ds, "shot": shot, "seeds": len(v), "full": full, **singles,
                         "distinct": distinct, "in_table3": in_table3})
    return {"records": len(rows), "settings": settings, "table3_groups": sum(s["in_table3"] for s in settings),
            "better": better, "tie": tie, "worse": worse, "distinct_table3": distinct_table3,
            "max_gap_table3": max_gap_table3, "max_gap_all": max_gap}


def fig3_two_row():
    """S5 用：把 fig3_fullgrid_acc.pdf（4 模型行 x 3 数据集列）裁成首行 GPT-2（124M）与末行 GPT-2 XL（1.5B）
    的两行对照图。行位置从 PDF 的面板边框矩形自动识别（每行 3 个面板共享 y0/y1），不手写坐标。"""
    import fitz
    from PIL import Image
    pdf = ROOT / "材料" / "figures" / "fig3_fullgrid_acc.pdf"
    out = ROOT / "材料" / "figures" / "fig3_slides_2row.png"
    page = fitz.open(pdf)[0]
    # get_drawings 取全部绘图对象；面板边框 = 宽>90pt 且 高>60pt 的矩形（三列同 y0/y1，去重后每行一个）
    frames = sorted({(round(d["rect"].y0, 1), round(d["rect"].y1, 1)) for d in page.get_drawings()
                     if d["rect"].width > 90 and d["rect"].height > 60})
    rows = []
    for y0, y1 in frames:
        if not rows or y0 - rows[-1][1] > 20:   # 与上一行间距 >20pt 才算新的一行（排除同行的重复边框）
            rows.append([y0, y1])
    assert len(rows) == 4, f"期望 4 行面板，识别到 {len(rows)} 行: {rows}"
    # 首行：标题在边框上方约 18pt，下方只需含刻度；末行：到页面底部（含 x 轴刻度与 xlabel）
    clips = [fitz.Rect(0, max(rows[0][0] - 18, 0), page.rect.width, rows[0][1] + 6),
             fitz.Rect(0, rows[-1][0] - 18, page.rect.width, page.rect.height)]
    imgs = []
    for c in clips:
        pix = page.get_pixmap(dpi=288, clip=c)   # 288dpi 渲染（与 latex-figure 规范一致）
        imgs.append(Image.frombytes("RGB", (pix.width, pix.height), pix.samples))
    gap = 48   # 两行之间留白（像素，约 12pt）
    canvas = Image.new("RGB", (max(i.width for i in imgs), sum(i.height for i in imgs) + gap), "white")
    y = 0
    for im in imgs:
        canvas.paste(im, (0, y))
        y += im.height + gap
    canvas.save(out)
    return out.name, canvas.size


def main():
    runs = load_runs()
    assert len(runs) == 48 and sum(len(v) for v in runs.values()) == 240, "期望 48 组 / 240 run，先跑完全网格"
    # 标准差统一按样本标准差（ddof=1，与 make_fullfigs 一致）；这里只校准 runs 的键完整性
    fig_name, fig_size = fig3_two_row()
    data = {
        "generated_from": "results/（raw JSON + samples CSV + cf_ablation_summary.csv）",
        "runs": 240, "groups": 48,
        "models": MODELS, "datasets": DATASETS, "main_model": MAIN_MODEL,
        "s5_fig": fig_name, "s5_fig_px": list(fig_size),
        "zeroshot": zeroshot_table(runs),
        "per_shot": {m: per_shot_table(runs, m) for m in MODELS},
        "variance": variance_stats(runs),
        "runtime": runtime_stats(runs),
        "flips_cases": flips_and_cases(runs),
        "s2_prior": pc_f_bars(runs),
        "trec_prior": trec_prior(runs),
        "ablation": ablation_stats(),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    z = data["zeroshot"]
    print("0-shot Δ(pp)  sst2 / agnews / trec")
    for row in z:
        print(f"  {row['model']:12}", " / ".join(f"{row[ds]['delta_pp']:+6.1f}" for ds in DATASETS))
    v = data["variance"]
    print(f"few-shot {v['fewshot_configs']} 配置：升方差 {v['variance_up']}，std 比值中位 {v['median_std_ratio']:.3f}")
    f = data["flips_cases"]
    print(f"翻转 {f['total']} = 修复 {f['fixed']} + 破坏 {f['broken']} + 双向翻错 {f['both_wrong']}")
    a = data["ablation"]
    print(f"消融 {a['records']} 条 / Table3 {a['table3_groups']} 组：单输入 vs 平均 优 {a['better']} / 平 {a['tie']} / 劣 {a['worse']}；"
          f"四值互异 {a['distinct_table3']} 组；最大差距 {a['max_gap_table3']}")
    print(f"总耗时 {data['runtime']['total_hm']}（{data['runtime']['total_min']:.1f} min）")
    print(f"S5 两行对照图 {fig_name} {fig_size[0]}x{fig_size[1]}")
    print("已写", OUT)


if __name__ == "__main__":
    main()
