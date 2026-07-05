#!/usr/bin/env python3
"""レイアウトエンジン v2: 問+解答欄を分解不能の1ブロックとして列パッキング
- 最小単位 = block: 末端設問1つ分の{ラベル群 + 解答欄}。これは絶対に分離しない。
- block高 <= 列高: そのまま縦に積む。溢れたら次の列へブロックごと移動。
- block高 > 列高: 複数列にまたぐ。各列にラベルを出し(カラムまたぎ記法)、解答欄を分割。
"""
import json, math, sys

H = 21
CELL = 30
MARKER_UNITS = 1  # ラベル1個分の高さ(マス換算, 概算)

def esc(s):
    return (s or "").replace("&","&amp;").replace("<","&lt;").replace(">","&gt;")

# ---- 末端設問 -> 解答欄の物理仕様(列の集合) ----
def answer_columns(af):
    """解答欄を『列に積めるセグメントの並び』として返す。
    各セグメント: {"cells":[None|str,...]} または {"marker": "始"/"終"}
    縦に連続して積まれる。splittable なら列境界で分割可。"""
    t = af["type"]
    cl = af.get("charLimit") or {}
    n = cl.get("max")
    count = af.get("answerCount", 1)
    fp = af.get("fixedParts") or {}
    prefix, suffix = fp.get("prefix") or "", fp.get("suffix") or ""
    ef = af.get("extractionFormat") or {}

    if t == "extraction" and ef.get("style") == "endpoints":
        ec = ef.get("endpointCharCount") or {}
        return {"segs":[{"marker":"始"},{"cells":[None]*(ec.get("start") or 3)},
                        {"marker":"終"},{"cells":[None]*(ec.get("end") or 3)}],
                "splittable": False}
    if t == "composition":
        total = n or 100
        segs=[]
        for i in range(math.ceil(total/20)):
            size=min(20,total-i*20); segs.append({"cells":[None]*size})
        return {"segs":segs,"splittable":True,"own_col":True}
    if t in ("choice","ordering"):
        return {"segs":[{"cells":[None]*count}],"splittable":False}
    if t in ("kanji_reading","kanji_writing"):
        return {"segs":[{"cells":[None]*4}],"splittable":False}
    if n:
        chars=list(prefix)+[None]*n+list(suffix)
        return {"segs":[{"cells":chars}],"splittable":True}
    chars=list(prefix)+[None]*8+list(suffix)
    return {"segs":[{"cells":chars}],"splittable":False}

# ---- 設問ツリー -> ブロック列 ----
# block: {"labels":[(text,low),...], "ans":answer_columns, "low":bool, "band":top-label or None}
def build_blocks(qs, blocks, label_stack=None, top_label=None):
    label_stack = label_stack or []
    for q in qs:
        low = q.get("confidence",1)<0.85 or (q.get("answerField") or {}).get("confidence",1)<0.85
        my_top = top_label if top_label is not None else q["label"]
        labels = label_stack + [(q["label"], low)]
        if q.get("children"):
            build_blocks(q["children"], blocks, labels, my_top)
        elif q.get("answerField"):
            blocks.append({
                "labels": labels,
                "ans": answer_columns(q["answerField"]),
                "low": low,
                "band": my_top,
            })

def seg_h(seg):
    return 1 if "marker" in seg else len(seg["cells"])

def block_h(b):
    return len(b["labels"]) * MARKER_UNITS + sum(seg_h(s) for s in b["ans"]["segs"])

# ---- パッキング ----
# 出力: cols = [ [piece,...] ], piece = {"labels":[...], "segs":[...], "low":bool}
#       bands = [{"label","col","at_top"}]
def pack(blocks):
    cols=[[]]; used=0.0; bands=[]
    def newcol():
        nonlocal used; cols.append([]); used=0.0
    for b in blocks:
        bh = block_h(b)
        own = b["ans"].get("own_col")
        # 作文など: 必ず単独で始める
        if own and used>0:
            newcol()
        # ブロックが現在列に入らない & 列高には収まる -> 改列してから置く(分離禁止)
        if not own and bh <= H and bh > (H-used) and used>0:
            newcol()
        if bh <= H:
            bands.append({"label":b["band"],"col":len(cols)-1,"at_top":(used==0.0)})
            cols[-1].append({"labels":b["labels"],"segs":b["ans"]["segs"],"low":b["low"]})
            used += bh
            if own: newcol()
        else:
            # カラムまたぎ: ラベルを各列頭に出し、解答欄を分割して複数列へ
            if used>0: newcol()
            segs = list(b["ans"]["segs"])
            # セルセグメントを1マス単位に展開(分割しやすく)
            flat=[]
            for s in segs:
                if "marker" in s: flat.append(s)
                else:
                    for c in s["cells"]: flat.append({"cell":c})
            idx=0
            first=True
            while idx < len(flat):
                avail = H - MARKER_UNITS*len(b["labels"])
                bands.append({"label":b["band"],"col":len(cols)-1,"at_top":True})
                chunk=[]; h=0
                while idx<len(flat) and h < avail:
                    fl=flat[idx]
                    chunk.append(fl); h+= 1; idx+=1
                # チャンクをセグメントに再集約
                segout=[]; buf=[]
                for fl in chunk:
                    if "marker" in fl:
                        if buf: segout.append({"cells":buf}); buf=[]
                        segout.append(fl)
                    else: buf.append(fl["cell"])
                if buf: segout.append({"cells":buf})
                cols[-1].append({"labels":b["labels"],"segs":segout,"low":b["low"],
                                 "cont": not first})
                first=False
                if idx<len(flat): newcol()
            used = H  # またいだ後は改列前提
            newcol()
    if cols and not cols[-1]: cols.pop()
    return cols, bands

# ---- 描画 ----
def render_piece(p):
    low=" low" if p.get("low") else ""
    labs="".join(
        f'<div class="mk{" low" if lw else ""}{" cont" if p.get("cont") else ""}">{esc(tx)}</div>'
        for tx,lw in p["labels"])
    segs=[]
    for s in p["segs"]:
        if "marker" in s:
            segs.append(f'<div class="seg-mk">{esc(s["marker"])}</div>')
        else:
            cells="".join(
                f'<div class="cell{" last" if j==len(s["cells"])-1 else ""}">'
                f'{("<span class=p>"+esc(c)+"</span>") if c else ""}</div>'
                for j,c in enumerate(s["cells"]))
            segs.append(f'<div class="run">{cells}</div>')
    return f'<div class="block{low}">{labs}{"".join(segs)}</div>'

def render_col(col):
    return f'<div class="pcol">{"".join(render_piece(p) for p in col)}</div>'

def render_band(bands, ncols):
    elig=[b for b in bands if b["at_top"]]
    # 同一ラベルが連続する列はまとめる
    segs=[]
    for k,b in enumerate(elig):
        start=b["col"]
        end=(elig[k+1]["col"]-1) if k+1<len(elig) else ncols-1
        if segs and segs[-1][2]==b["label"] and segs[-1][1]==start-1:
            segs[-1]=(segs[-1][0],end,b["label"])
        else:
            segs.append((start,end,b["label"]))
    html=[];covered=0
    for start,end,label in segs:
        if start>covered:
            html.append(f'<div class="bseg empty" style="--span:{start-covered}"></div>')
        html.append(f'<div class="bseg" style="--span:{end-start+1}">{esc(label)}</div>')
        covered=end+1
    if covered<ncols:
        html.append(f'<div class="bseg empty" style="--span:{ncols-covered}"></div>')
    return f'<div class="band">{"".join(html)}</div>'

def render_section(s):
    blocks=[]; build_blocks(s.get("questions") or [], blocks)
    cols,bands=pack(blocks)
    body="".join(render_col(c) for c in cols)
    return (f'<div class="section">'
            f'<div class="sec-head">{esc(s["label"])}</div>'
            f'<div class="sec-body">{body}</div></div>'), len(cols)

def render(data):
    title=esc((data.get("meta") or {}).get("title") or "テスト解答用紙")
    parts=[];total=0
    for s in data.get("sections") or []:
        h,n=render_section(s); parts.append(h); total+=n
    return f"""<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8">
<title>{title}</title><style>
:root{{--cell:{CELL}px;--line:#1a1a1a;}}
*{{box-sizing:border-box;}}
body{{margin:0;background:#e8e6e0;font-family:"Hiragino Mincho ProN","Yu Mincho",serif;}}
.sheet{{background:#fff;margin:16px auto;padding:24px 20px;width:max-content;
 display:flex;flex-direction:row-reverse;align-items:flex-start;gap:14px;}}
.titlebar{{writing-mode:vertical-rl;font-size:18px;letter-spacing:.16em;}}
.namebox{{writing-mode:vertical-rl;border:2px solid var(--line);height:{H*CELL}px;
 width:calc(var(--cell) + 12px);font-size:15px;padding:14px 6px;
 letter-spacing:.5em;text-align:left;}}
.section{{display:flex;flex-direction:column;}}
.sec-head{{border:1.5px solid var(--line);text-align:center;font-size:16px;padding:2px 0;}}
.band{{display:flex;flex-direction:row-reverse;margin-top:-1.5px;}}
.bseg{{width:calc(var(--span)*(var(--cell) + 9px));border:1.5px solid var(--line);
 margin-left:-1.5px;text-align:center;font-size:13px;padding:1px 0;min-height:22px;}}
.bseg.empty{{border-top:none;}}
.sec-body{{display:flex;flex-direction:row-reverse;gap:5px;padding-top:6px;
 min-height:{H*CELL+10}px;align-items:flex-start;}}
.pcol{{display:flex;flex-direction:column;gap:4px;}}
.block{{display:flex;flex-direction:column;border:1.5px solid var(--line);}}
.mk{{border-bottom:1px solid var(--line);background:#f3f1ea;text-align:center;
 font-size:12px;padding:1px 0;}}
.mk.cont{{background:#e7eef3;font-style:italic;}}
.run{{display:flex;flex-direction:column;}}
.seg-mk{{text-align:center;font-size:11px;background:#f3f1ea;border-bottom:1px solid var(--line);}}
.cell{{width:var(--cell);height:var(--cell);border-bottom:1px dashed #999;
 display:flex;align-items:center;justify-content:center;}}
.cell.last{{border-bottom:none;}}
.p{{font-size:15px;}}
.low{{outline:2px solid #c43c3c;outline-offset:1px;}}
.stats{{writing-mode:vertical-rl;font-size:11px;color:#888;}}
@media print{{body{{background:#fff;}}.sheet{{margin:0;}}@page{{size:B4 landscape;margin:8mm;}}}}
</style></head><body><div class="sheet">
<div class="titlebar">{title}</div>
<div class="namebox">三年　　組　　号　　氏名</div>
{"".join(parts)}
<div class="stats">総列数 {total}・高さ {H}マス固定</div>
</div></body></html>"""

if __name__=="__main__":
    src=sys.argv[1] if len(sys.argv)>1 else "/home/claude/extraction-fixed.json"
    dst=sys.argv[2] if len(sys.argv)>2 else "/mnt/user-data/outputs/answer-sheet-v2.html"
    data=json.load(open(src))
    open(dst,"w").write(render(data))
    print(f"generated: {dst}")
