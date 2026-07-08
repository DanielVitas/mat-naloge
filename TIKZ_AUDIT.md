# TikZ audit — cumulative status

Tracks which TikZ figures have been verified against the original PDF page
and which still need attention. Each session should read this file first,
then audit a batch (3-4 figures), update the table, and commit.

## Scope

Every problem with `tikz_count >= 1` and a `tikz_originals` entry across
2011–2025. The pre-2017 corpus needs the deepest attention because those
figures were generated heuristically.

Coverage:
- 2017–2025: previously verified (see TIKZ_2017PLUS_STATE.md in outputs/)
- Pre-2017: ongoing in this file

## Per-figure status — pre-2017

Status legend: ✓ = verified faithful, ◐ = TikZ fixed this session,
◒ = original crop fixed this session, ⚠ = needs work, ? = not audited.

### 2011

| n   | paper                              | status | notes                                 |
|-----|-----------------------------------|--------|---------------------------------------|
| 481 | 2011_Spomladanski_Pola1_OR        | ◐      | curve clipped + left domain extended  |
| 483 | 2011_Spomladanski_Pola1_OR        | ◐      | 120° label repositioned               |
| 487 | 2011_Spomladanski_Pola1_OR        | ◐      | fabricated Q3 branch removed; axes tightened |
| 488 | 2011_Spomladanski_Pola1_OR        | ✓      | (earlier session)                     |
| 492 | 2011_Spomladanski_Pola2_VR        | ✓      |                                       |
| 498 | 2011_Jesenski_Pola1_OR            | ✓      | Venn diagram, matches                 |
| 505 | 2011                              | ✓      | (earlier session)                     |
| 506 | 2011                              | ✓      | (earlier session)                     |
| 515 | 2011                              | ✓      | (earlier session)                     |

### 2012

| n   | paper                              | status | notes                                 |
|-----|-----------------------------------|--------|---------------------------------------|
| 525 | 2012_Spomladanski_Pola1_OR        | ◐      | rebuilt coord system; table TikZ kept; A point restored |
| 528 | 2012_Spomladanski_Pola1_OR        | ✓      | five panels of y=f(x), matches        |
| 530 | 2012_Spomladanski_Pola1_OR        | ✓      | square w/ arc, matches                |
| 532 | 2012_Spomladanski_Pola1_OR        | ✓      | vectors a, b                          |
| 537 | 2012_Spomladanski_Pola1_OR        | ◐◒    | TikZ clipped; original crop replaced (was empty)  |
| 556 | 2012                              | ✓      |                                       |
| 566 | 2012                              | ✓      |                                       |

### 2013

| n   | paper                              | status | notes                                 |
|-----|-----------------------------------|--------|---------------------------------------|
| 599 | 2013_Spomladanski_Pola1_OR        | ✓      | empty coord                           |
| 622 | 2013_Jesenski_Pola1_OR            | ✓      | complex plane w/ i, 1                 |
| 623 | 2013_Jesenski_Pola1_OR            | ◐      | β repositioned multiple times         |
| 624 | 2013_Jesenski_Pola1_OR            | ◐      | parabola + line; scaled up            |
| 625 | 2013_Jesenski_Pola1_OR            | ◐      | empty grid; cell count corrected to 11×10 |
| 626 | 2013_Jesenski_Pola1_OR            | ◒      | original crop replaced (was cut off)  |
| 630 | 2013_Jesenski_Pola1_OR            | ◐      | sine + shaded; y-ticks added          |

### 2014

| n   | paper                              | status | notes                                 |
|-----|-----------------------------------|--------|---------------------------------------|
| 660 | 2014_Spomladanski_Pola1_OR        | ◐      | rational function; a=8, b=-4 confirmed; asymptotes x=-1, x=4, y=2 |
| 688 | 2014_Jesenski_Pola1_OR            | ◐      | empty coord; x-axis extended to ±7.5  |
| 692 | 2014_Jesenski_Pola1_VR            | ◐      | piecewise linear; (-2,0)→(0,2)→(1,2)→(2,0); cases display mode |

### 2015

| n   | paper                              | status | notes                                 |
|-----|-----------------------------------|--------|---------------------------------------|
| 727 | 2015_Spomladanski_Pola1_OR        | ◐      | sin coord; π at 3rd tick (π/3 spacing)|
| 731 | 2015_Spomladanski_Pola1_OR        | ◐      | lake blob; A and B now on boundary    |
| 761 | 2015_Jesenski_Pola1_OR            | ◐      | two number lines; original crop fixed |
| 763 | 2015_Jesenski_Pola1_OR            | ◐      | three triangles; fabricated text removed; 2.2 rebuilt |
| 773 | 2015                              | ✓      |                                       |
| 779 | 2015_Jesenski_Pola1_OR            | ◐      | two shaded circular segments (was teardrop) |

### 2016

| n   | paper                              | status | notes                                 |
|-----|-----------------------------------|--------|---------------------------------------|
| 800 | 2016_Spomladanski_Pola1_OR        | ◐      | line through A, B; dashed projections |
| 808 | 2016_Spomladanski_Pola1_OR        | ◐      | cubic; itemize → underlined lines     |
| 818 | 2016_Spomladanski_Pola1_OR         | ◐◒    | empty coord; axes extended to ±5, y=4 tick added; original crop re-cropped (was wrong bbox); x/y "1" labels aligned to "0" **[rescaled 0.45→0.55, cap/unit 0.44; hash 423935bc0d73]** |
| 820 | 2016_Spomladanski_Pola1_OR         | ◐◒    | two circles + equilateral △; A/B labels to line level; K1/K2 moved up-left/up-right; crop re-cropped to figure **[rescaled 1.0→0.7, cap/unit 0.35; hash 8b6d925c7886]** |
| 839 | 2016_Jesenski_Pola1_OR             | ◐◒    | complex plane z,w. **w corrected -2+2i → -3+2i** (matched -3 tick); added z vertical dashed to axis; full integer ticks; crop re-cropped (was whole-problem). NOTE: table row was wrongly "836" **[rescaled 0.7→1.0, cap/unit 0.24; hash c901298a8a2a]** |
| 847 | 2016_Jesenski_Pola1_OR             | ◐◒    | empty coord (log graph); axes ±4/5 → symmetric ±3.5, ticks ±1,2,3; labels consistent [below left] with 0; crop re-cropped to figure **[rescaled 0.6→1.0, cap/unit 0.24; hash a289cdd210af]** |
| 843 | 2016_Jesenski_Pola1_OR             | ◐◒    | four conics (2 circles + 2 ellipses). **C corrected (1,-0.7) → (2/√5,-2/√5)** = ellipse∩ellipse; A/C labels → above right; axis number labels nudged off curves to match original (y 1/2 lowered into clear zones, negatives on left); 0 → below left; crop re-cropped **[rescaled 0.9→1.1, cap/unit 0.22; hash 0b4dc29d3ae0]** |
| 854 | —                                  | n/a    | does not exist (stale table entry)    |
| 862 | 2016_Jesenski_Pola2_VR             | n/a    | exists but tikz_count=0, no figure (was a Limita topic reassignment, not a figure) |

**2016_Jesenski_Pola2_VR Pola1_OR figures: none.** 2016 Pola1 figure audit complete (818, 820, 839, 843, 847). (NOTE: #866 in 2016_Jesenski_Pola2_VR had a text-only "draw the graph" empty-coord that was authored later — see the MISSED Pola2_VR table below.)

### Pre-2017 Pola2_VR figures the original table MISSED (genuinely unaudited)

The table above tracked mostly Pola1_OR. These second-paper (Pola2_VR) figures
exist with tikz_count>=1 and were never listed:

| n   | paper                              | status | notes |
|-----|-----------------------------------|--------|-------|
| 538 | 2012_Spomladanski_Pola2_VR        | ◐◒    | **authored from scratch** (latex had no tikzpicture, only orphaned placeholder SVG). fig1 = empty coord ±6.5, ticks ±1..6, scale 0.35 (~146pt); inserted block into latex after item a); crop re-cropped. fig2 (part d) ADDED: cubic f1(x)=(x+a)^3-1, inflection (-a,-1) with dashed construction, labels -a/0/1/a & 1/-1, curve label; tikz_count now 2 **[rescaled both figs →1.0, cap/unit 0.24; hashes c9a87bc260bc / 99668ae60fb0]** |
| 578 | 2012_Jesenski_Pola2_VR            | ◐◒    | **authored from scratch** (no tikzpicture in latex). empty coord for f=2x/(x²+1): wide x ±1..6 (axis -7..7.2 arrow), y ±1,2,3 (axis ±4 arrow); inserted after item a); crop re-cropped |
| 644 | 2013_Jesenski_Pola2_VR            | ◐◒    | **authored from scratch**: exponential f=2·3^(1-x) through A(0,6),B(1,2), decaying to x-axis; very thick curve; x ticks -3..8, y 1..7; scale 0.7 to match original's larger labels; crop re-cropped |
| 672 | 2014_Spomladanski_Pola2_VR        | ◐◒    | **authored**: empty grid for quadratic, ALL integers labeled (x -6..6, y -4..4); scale 0.8 to match original's larger labels; crop re-cropped |
| 683 | 2014_Spomladanski_Pola2_VR        | ◐◒    | **authored**: blank complex plane (Re/Im axes, ticks −4..4), labels 0 (below-left), 1 (below), i (left); tikzpicture inserted into latex (was PNG-only); scale 0.95 (matches original label size); hash a15e3a44a563 |
| 710 | 2014_Jesenski_Pola2_VR            | ◐◒    | **authored** (latex was PNG-only): empty coord for parabola, x/y ticks −8..8, arrows on +x/+y, labels 0/1(x)/1(y)/x/y; inserted block after item a); scale 0.43 (matches original's large labels / dense cells); crop re-cropped (top was cut off, "y" label missing); hash d62467940e12 |
| 750 | 2015_Spomladanski_Pola2_VR        | ◐◒    | **authored 2 figs** (latex was PNG-only, tikz_count 1→2): fig1 (part a) empty coord x −6..6, y −3..3, arrows +x/+y, labels 0/1/1/x/y; fig2 (part d) ADDED = drawn curve y=f(\|x\|)=(\|x\|−1)/(\|x\|+1), cusp (0,−1), zeros ±1, asymptote y=1; scale 0.4 (cap/unit 0.62); both originals re-cropped, fig2 original added; hashes 212bb41b05b4 / bbb68a662f25 |
| 785 | 2015_Jesenski_Pola2_VR            | ◐◒    | **authored** (latex was PNG-only, tikz_originals was empty/absent — original PNG created from page): graph y=2x·sin(3x), small left hump touching origin, main hump 0→π/3 hatched (north east lines), small dip below axis past π/3; labels 0/π/3/x/y; xscale 2.0 yscale 1.55 (matches stretch + label size); hash a2fd811d0195 (π/3 label nudged left) |
| 791 | 2015_Jesenski_Pola2_VR            | ◐◒    | **authored** (latex was PNG-only): oblique cube ABCDEFGH, square front face ABFE, depth (0.47,0.575)·s up-right; hidden vertex D → dashed edges DA/DC/DH, rest solid; vertex labels + edge label a; NO P/S (not in original); scale 1.8 (enlarged per request, labels relatively smaller); original re-cropped to just the cube; hash 30047613863b |
| 794 | 2015_Jesenski_Pola2_VR            | ◐◒    | **authored** (latex was PNG-only; original crop was wrong region — showed text): empty coord for plotting A/B/C/D, x ticks −1..7, y ticks −1..8 (tall), arrows +x/+y, labels 0/1(x)/1(y); scale 0.4 (cap/unit 0.6); inserted after item a); crop fixed to the coordinate system; hash 9bd2821d5ac5. FIXED transcription error: stored latex said B(5,7); page clearly shows B(5,1) (same "1" glyph as A(1,1)) — corrected to $B(5,1)$ in bodies.json + html |
| 832 | 2016_Spomladanski_Pola2_VR        | ◐      | **authored** (latex was text-only, tikz_count 0→1): triangle $ABC$ with vectors $\vec a=\vec{BC}$/$\vec b=\vec{CA}$/$\vec c=\vec{AB}$ as arrows + doubled outer triangle $A'B'C'$ (exact construction $B'=2B-A$, $C'=2C-B$, $A'=2A-C$); inserted tikzpicture after intro paragraph (before enumerate); $A$ label nudged up-and-right to match original; original crop tightened to figure-only (top/bottom text stripped); hash 333591ec91db |
| 866 | 2016_Jesenski_Pola2_VR            | ◐      | **authored** (latex was text-only, tikz_count 0→1): empty coordinate system for part b) "Narišite graf funkcije f" (f(x)=\|x+2\|+\|1−x\|). Axes x −5→+5 (arrow right), y −5→+7 (arrow top, taller for the f-range); ticks x −4..4 / y −4..6; only 0/1/1 labeled; #269 matura style (thin 0.5pt axes, ±0.1 straddle ticks, 0 below-left, x-num [bl,xshift6,yshift-2], y-num [bl,yshift6]); scale 0.58 (cap/unit ≈0.42 matches original — original ticks are one-sided x-up/y-right but normalized to the #269 straddle standard); inserted via \begin{center} after item b); hash 2f3bd702e228 |

## Non-empty figures audit (recent years — worklist §2) — ✅ COMPLETE (all 36 done, 2026-06-28)

Verifying existing non-empty figures (curves/shapes/vectors) against originals,
one batch at a time, montage each. List: 16, 26, 112, 120, 129, 134, 140, 145,
168, 193, 239, 259, 266, 272, 307, 308, 321, 323, 328, 330, 343, 344, 351, 360,
363, 367, 383, 393, 398, 400, 412, 430, 446, 452, 458, 459 (already-done elsewhere:
314, 481, 487, 498, 530, 537, 538, 624, 779). **ALL 36 audited & synced** (last run
343→459 on 2026-06-28; caches at v=602195 / mat-tikz-722; Daniel to push via push.command).

| n   | paper                              | status | notes                                 |
|-----|-----------------------------------|--------|---------------------------------------|
| 16  | 2025_Spomladanski_Pola1_VR        | ◐      | piecewise (semicircle 0→4 dip −2 + triangle peak (5,3)) faithful; **scale 0.55→0.95** (labels were too large; original cap/unit 0.256). hash 296ba923db1d |
| 26  | 2025_Spomladanski_Pola2_OR        | ◐      | vectors a⃗ (horiz) & b⃗ at 120°, 4 units w/ tick marks — faithful; **scale 0.55→0.95** (original cap/unit 0.253). hash 3bb77ec5a103 |
| 112 | 2021_Spomladanski_Pola1_VR        | ✓      | empty complex plane (i dot, 0, 1) for the student to draw sets A & B — faithful, no change |
| 120 | 2021_Spomladanski_Pola2_OR        | ◐      | cubic p(x)=−3x(x−0.6)(x−1.4); **plot domain extended** −0.3:1.7 → −0.7:1.9 + frame \clip so the curve fills the frame top-left→bottom-right like the original. hash c3455bdc0f43 |
| 129 | 2022_Jesenski_Pola1_OR            | ◐      | line y=x+2 through (−2,0),(0,2); **scale 0.6→0.45** (orig has large labels, cap/unit 0.51 — scaled DOWN to enlarge labels to match) + **added integer tick dashes −3..3 on both axes** (orig has them, was missing). hash 5ceca1b32309 |
| 134 | 2022_Jesenski_Pola1_OR            | ◐      | complex plane (draw 2z, z̄); **scale 0.5→0.95** (labels too large) + **i marker dot→tick dash** (per Daniel: i should be a normal dash like the 1-tick, not a filled dot). hash 2b31254bc46f |
| 140 | 2022_Jesenski_Pola1_OR            | ◐      | hyperbola (vertices ±4, F₁=−√20); **F₁ & B labels → above-left** of their dots (matching orig); **dots enlarged** 2pt→circle(0.14) units; **branch domain extended** 4:7→4:8 / −7:−4→−8:−4 so branches fill the frame. hash dec615125a00 |
| 145 | 2022_Jesenski_Pola1_VR            | ◐      | complex plane (draw z₁,z₂,z₃); **scale 1.0→1.85** (orig has small labels, cap/unit 0.13) + **i marker dot→tick dash**. hash 80e0c5221998 |
| 168 | 2022_Spomladanski_Pola1_OR        | ◐      | complex plane (draw z, z̄); **scale 0.5→0.95** + **i marker dot→tick dash** (the y=1 foreach tick serves as the dash). hash a4e88538851e |
| 193 | 2022_Spomladanski_Pola2_VR        | ◐      | graph h(x)=(2−eˣ)²; **plot domain −2.5:1.5 → −3:1.45** so the left plateau (→4) reaches the frame edge like the original. hash 3ab7edb4f6a3 |
| 239 | 2023_Spomladanski_Pola1_OR        | ◐      | parabola f=6−x² + rectangle OATD; **aspect ratio fixed** uniform scale 0.7 → xscale 1.16/yscale 0.7 (orig x:y≈1.66, parabola was too narrow); **T label → above-right** of corner. hash 0013259ce364 |
| 259 | 2024_Jesenski_Pola1_OR            | ◐      | reflection grid, T(−1,2); **scale 0.55→0.7** (labels too large) + dash-pattern rescaled (on 1.98 off 1.19) to keep grid density. hash 1fd885d45a51 |
| 266 | 2024_Jesenski_Pola1_OR            | ◐      | rational fn (3x+5)(x−3)/((x+2)(x−2)) with A,B,C; **axes extended +x/+y/−x, reduced −y** per Daniel (clip −6.5..6.5 × −2.7..6.5), branch domains extended to fill; **scale→0.46** (orig has large labels); B/−2 labels separated; A nudged left. hash 7fb4853b8cd8 |
| 272 | 2024_Jesenski_Pola1_OR            | ◐      | parabolic arch + inscribed rectangle; **removed "y" axis arrow/label** (orig has plain vertical line + "4" at peak); "4"→above-left; **rectangle outline thick→very thin**. hash 25b4069738d2 |
| 307 | 2024_Spomladanski_Pola1_VR        | ◐      | empty Im/Re grid (draw set A); **grid → light (black!40) + very thin + denser dashes (on 1.42 off 0.85)**; **7 boxes/side (grid ±7)**; **scale 0.5→1.0**; i kept dot-free (orig has a small dot — per Daniel #134/#145 no-dot preference). hash 12f386a2001c |
| 308 | 2024_Spomladanski_Pola1_VR        | ◐      | empty Im/Re grid (draw set B); same treatment as #307 (light thin dense grid, 7 boxes/side, scale 1.0, no i-dot). hash 12f386a2001c |
| 321 | 2024_Spomladanski_Pola2_OR        | ◐      | sinusoid f=2sin(x)+3 with (−π/2,1) min & (π/2,5) max; dots enlarged (circle 0.1); (−π/2,1) label centered-above the min; point labels font=\small; scale 0.45→0.6. hash acd1fe01937e |
| 323 | 2024_Spomladanski_Pola2_OR        | ◐      | geometric-sequence points (ratio −1.5) on dashed grid; **grid → rectangles** (xstep 1, ystep 0.5) so half-y-step lines appear; scale 0.5→0.7. hash febe0d603125 |
| 328 | 2017_Jesenski_Pola1_OR            | ◐      | bell curve 2e^(−x²/2), pts (±1,1.213); **horizontal dashed line symmetric ±1.4**; verticals extend up; single "0" bottom-left of origin (orig had two — not copied), aligned; "2" nudged above the curve; scale 0.7→0.9. (was stale SVG — re-rendered.) hash bbcdbec5504b |
| 330 | 2017_Jesenski_Pola1_OR            | ◐      | **2 figs** (draw sets A & B), identical empty complex planes; integer tick dashes 4/side on both axes; i on its tick (no dot); scale 0.55→0.8. hash 341b7bb89030 (both figs) |
| 343 | 2017_Spomladanski_Pola1_OR        | ◐      | parallelogram ABCD + lines p,q,r over x-axis. **p,q corrected to slope 1 along slant edges A→D / B→C** (were slope ~1.8, diverged); fill gray!40→gray!35; **B,C → `[above right,xshift=6pt]` so they sit at A's & D's heights, shifted right**; **added integer tick dashes x −4..4 / y −2..3** (orig has them; was only 1 each); **x-axis extended −1→−4.5 and line r extended −1→−4.1** to match original's near-full-width axes (orig r −4.07..4.05). bodies+html+svg synced. hash 8be0c39741b1 |
| 344 | 2017_Spomladanski_Pola1_OR        | ◐      | 3-circle Venn (sets A,B,C; elements 1–7). **circle centers re-measured from original** (Hough): A(0,0) B(2.33,1.02) C(2.12,−1.43) r2 — were lopsided (1.7,0.7)/(1.4,−1.5), overlap too heavy; **all 7 digit positions + A/B/C labels re-placed from measured centroids** (1,2 stacked in A-only; 5 A∩B; 6 B-only; 4 triple; 3 A∩C; 7 C-only). scale 0.7. hash 1bbf56d5e6fe |
| 351 | 2017_Spomladanski_Pola1_OR        | ◐      | cubic p(x)=−0.5(x+2)(x−1)² (roots −2, double 1; p(0)=−1). **full rebuild to match orig (unit 59px)**: frame ±4.3 both axes (was tiny −3.5..2.5 / ±3); **added integer tick dashes x{−4,−3,−1,2,3,4} y{−4..−2,1..4}** (orig has them, were missing); **domain −2.7:1.6 → −2.66:2.4** so right branch descends to lower-right like orig; **added "p" curve label** top-left; dots at (−2,0)(1,0)(0,−1) sized 0.09u; scale 0.65→0.8 (cap/unit 0.29). y=1 label kept LEFT per convention (orig has it right). hash cf703aebe1ca |
| 360 | 2018_Jesenski_Pola1_OR            | ◐      | three lines p₁:y=x+2, p₂:y=x/2+3/2, p₃:y=1. **CRITICAL: p₁ was miswritten** (endpoints gave y≈x+1.46, missed (−2,0)&(0,2) dots → lines NOT concurrent); fixed so all three meet at (−1,1) (= answer to part b). **added missing (0,1) dot**; **added tick dashes** x{−4,−1,1,2,3,4} y{−1,3,4} (orig has them); frame/extents + p₁p₂p₃ labels re-measured (unit 79px); scale 0.8→1.05; dots 0.08u; y-labels right (lines occupy left). hash f66cbe72f51e |
| 363 | 2018_Jesenski_Pola1_OR            | ◐      | quadratic f(x)=−0.5(x+2)(x−3) through A(0,3),B(−2,0),C(3,0). math was correct; **widened frame to match orig ±5** (was −3.5..4.5/−3..4.5), unit 59px uniform; **added integer tick dashes −5..5 both axes** (orig has them, were missing); **domain −2.7:3.7 → −3.6:4.6** so arms reach the frame bottom; scale 0.7→0.8; dots 1.5pt→0.08u; A/B/C labels unchanged (already matched). hash 7295216b509b |
| 367 | 2018_Jesenski_Pola1_OR            | ◐      | odd cubic, extrema (−4,4)&(4,−4). **CRITICAL: function was wrong** (was −(3/32)x(x²−48) → f(4)=+12, dots floated OFF the curve & contradicted table "f(4) negativna"); corrected to **f(x)=(1/32)x³−(3/2)x** (f(4)=−4, dots now ON curve at local max/min; crosses x at 0,±√48). **wide frame to match orig** x −8..8.7 / y −4.9..6 (unit 39.5px); **added tick dashes** x{−6..6} y{−4..5}; scale 0.55→0.58; dots 0.11u. hash e07a2557a69d |
| 383 | 2018_Spomladanski_Pola1_OR        | ◐      | parabola y=(x−1)² + line through (0,4) & A(2,1), intersect at A & B. **CRITICAL: line was slope −2** (endpoints (−1.5,7)-(4,−4)) → missed A(2,1); **B was wrong** at (−0.5,5.5). Fixed: line **y=−1.5x+4**, B = true intersection **(−1.5,6.25)**. **added missing (0,1) & (0,4) dots** (orig has them); GeoGebra-style **wide frame** x −9.7..10 / y −6..10 (unit 38.7px) + tick dashes every integer; scale 0.7→0.55; B label [above left]→[left] per Daniel. hash 8f347249cc4c |
| 393 | 2019_Jesenski_Pola1_OR            | ◐      | empty complex plane (student draws z₁=2+i & M). **added integer tick dashes −3..3 both axes** (orig has them, was 1 tick); **i dot→tick dash** (no dot, per #134/#145 pref; orig has a small dot); scale 0.85→1.05 (unit 79px). **NOTE: block was shared verbatim with #452** — used targeted in-entry replace so #452 untouched (still old block, audit later). **EDEADLK on mounted .svg write → use temp-file + os.replace.** hash df5223c7dfb2 |
| 398 | 2019_Jesenski_Pola1_OR            | ◐      | graph of odd f(x)=2x/(1+x²), max (1,1) min (−1,−1) with dashed construction lines + "f" label. math/shape were correct; **added x-axis tick dashes −4,−3,−2,2,3,4** (orig has them, ±1 use the dashed lines); **widened frame** −3.5..4 → ±4.5 (unit 78.7px), taller y ±2.5, curve domain → −4.4:4.4 (tails shown); scale 1.0→1.1; dots → 0.05u. hash 4f9d7fcd13e9 |
| 400 | 2019_Jesenski_Pola1_OR            | ◐      | ellipse center (3,−1) a=5 b=3, vertices A(−2,−1)B(3,−4)C(8,−1)D(3,2) dotted (labels are in problem text, not figure). ellipse+dots were correct; **added integer tick dashes** x −9..9 / y −4..4 (GeoGebra-style wide frame x ±10 / y ±5, unit 39.4px); scale 0.45→0.58; dots 3pt→0.1u. hash a1f473bd9ffe |
| 412 | 2019_Spomladanski_Pola1_OR        | ◐      | points A(−1,1)B(1,1)C(0,−3) for student to draw vectors a⃗=CA, b⃗=CB. points/labels were correct; **added integer tick dashes** x −3..3 / y −2..3 (C is the dot at (0,−3)); frame → x ±3.3 / y ±3.3 (unit 78.5px); scale 0.85→1.15; dots 1.5pt→0.06u; y "1" stays left (orig confirms). hash 0d86afea7569 |
| 430 | 2020_Jesenski_Pola1_OR            | ◐      | line f=x+1 & g=28/(6x−7), intersections A,B, vert asymptote x=7/6. **CRITICAL bugs:** g had NO clipping → blew up to a 28000px-tall degenerate render; **A was misplaced** at (−3.5,−2.5) (on f but not g). Fixed: **\clip g branches** to frame; **A=(−7/3,−4/3)** (true intersection on g's left branch); B=(2.5,3.5) ok; **added integer ticks** −5..5 both axes (GeoGebra wide frame x −5.7..6 / y −5.7..6.5, unit 43.7px); dashed asymptote; f/g/A/B labels measured. hash 74ca106474c7 |
| 446 | 2020_Spomladanski_Pola1_OR        | ◐      | circle K + line p. **CRITICAL bugs:** circle was r=1.7 (should be **r=2**, passes ±2); line p was **y=−x (a diameter through centre)** → no smaller segment. Fixed: K=(0,0) r2; p=**chord y=−x−2** through (−2,0)&(0,−2) (cuts smaller lower-left segment, = the problem). **added integer ticks** −4..4 both axes (unit 59px, frame ±4.4); ±2 labels at circle edges; p label nudged straight up per Daniel. hash 7b5af3ecc9fb |
| 452 | 2020_Spomladanski_Pola2_VR        | ◐      | empty complex plane (draw set, part 3). was the OLD block shared with #393; **added integer tick dashes −3..3 both axes**, i dot→tick dash; scale 0.85 (unit 57.7px — bigger labels than #393 so kept 0.85, not 1.05). now its own block (shared-block dup resolved). hash fe0bbf97fec7 |
| 458 | tb-ex-004                         | ◐      | radian/degree protractor (degrees 0–350, radian fractions π/6…, radian decimals 0–6, 4 colored quadrants I–IV). orig is a high-detail scan (1° ticks + fine outer radian ring); Daniel chose to KEEP the clean simplified TikZ version. only change: **outer circle 5.55→5.7** (Daniel iterated bigger then back: 5.9→5.8→5.7). hash 650507733682 |
| 459 | tb-ex-005                         | ◐      | 4-panel unit circles (a 44° b 222° c 111° č 333°), student draws sin/cos. **CRITICAL: b/c angles were swapped** (was 111/222) → fixed to match orig panel order a)44 b)222 c)111 č)333. **restyled per Daniel** to match orig: coral axes/labels RGB(223,120,93), slate circle/radius RGB(74,101,114), radius **crosses** the circle (→ \ang:1.18), labels `below left` (+1 inside, −1 outside). one combined tikz, scale 2.1, 4 scopes. (č needs ensure_ascii=False in sync.) hash e5e15c82c23d |

## Coordinate-system fault sweep (2026-07-07) — worklist §3

All 158 coordinate-system TikZ figures were screened (automated ink-bbox
aspect + glyph-size metrics, then per-figure visual judgment vs the
original). **44 flagged faulty** — gallery `_coordfaults_202607070900.html`
(TikZ left, original right), machine-readable `_coordfaults_list.json`.
Fix per the usual protocol (one per turn, montage per RULE #1). Fault
groups:

- labels TOO BIG (rescale ↑, like #210): ~~77, 106, 157, 210, 236~~ **FIXED
  2026-07-07 batch 1** (77: scale 0.48→0.6, cap/unit 0.383, hash 2d3818785c90;
  106: →0.81 + ticks −4..4 + axis ±4.4/4.6, hash 712adc5eca79; 157: →1.82 +
  x ticks to ±3π/2, axis ±5.4, y ticks ±1,±2, hash 2866cf613a01; 210: →1.21 +
  x axis ±3.4/3.6 + y ticks every π/4, hash 5d6440b221ec; 236: →0.91 + ticks
  x −6..6 / y −5..5, axis ±6.3/6.5 & −5.2..5.5, hash 7e6883b93f79; caches
  v=602203 / mat-tikz-730). **Batch 2 FIXED 2026-07-07** (128: 0.55→0.91,
  ticks x −6..6 / y −3..3, hash 209404ecd010; 186: 0.4→0.36 + negative arms
  added, axes ±11/12.2, unlabeled ticks ±5/±10, hash 86625d8a80a3; 349:
  0.55→1.13 + ticks −4..4, hash 419004e204cf; 361: 0.55→0.85 + ticks −5..5,
  axes −5.3..5.7, hash 2d2524740eb8; 399: 1.8→2.7 (geometry kept), hash
  94e0d20e4714 — **NOTE: 399.html inline PROBLEM had a STALE block (bodies
  had been updated without the page in some past session) — page now
  re-synced to bodies**; caches v=602204 / mat-tikz-731). **Batch 3 FIXED
  2026-07-08** (435: 0.8→1.39 + π/3-ticks k=−7..7 (were −5..5), axis
  −7.55..8.0, y ticks ±3, hash aeb5563373c5; 481: 0.65→0.9, x axis ±3.05/
  3.15 + bare tick at 3, y bottom −3→−2.4, clip updated, hash 3a20ec61f93c;
  487: 0.6→1.77 + **curve corrected a=4→a=2** (orig f(1)=2) + long LEFT
  x-arm to −2.7 (was cut at −0.2), y −0.75..3.55, hash 26d28d02c0bc; 488:
  0.45→0.84 + y made symmetric −6.6..6.7 ticks −6..6 (was −7.4..5.4),
  hash ff98e39b3f52; 532: 0.8→1.0 + neg-x-arm ticks removed (orig bare) +
  y tick −6 added, hash 8b2c34ee6db1 — page-drift also found & fixed on
  435.html; caches v=602205 / mat-tikz-732). **Batch 4 FIXED 2026-07-08**
  (556: 0.85→1.13 + y-axis shortened to −2.5..5.0 ticks −2..4 (was −5..6),
  hash 0395a1431217; 599: 0.45→1.13 + x −3.7..5.0 ticks −3..4, y ±5 ticks
  −4..4, hash 59763a5a6557; 624: **anisotropic orig** (unit_x 112px /
  unit_y 88.6px) → xscale 1.95 / yscale 1.55, ranges x −1.95..4.8 / y
  −0.64..6.05, domains trimmed to orig, hash ba581e485735; 625: 0.5→0.68
  + **grid corrected 11×10 → 12×10** (x −6..6, y −5..5 — earlier audit's
  cell count was wrong), hash 54d724fc3314; 773: extents were the real
  fault, not font — orig is a big sparse plane x −8.2..8.5 / y −7.4..7.8
  with ONLY the 1-ticks; rebuilt at 0.7, extra ticks removed, hash
  fe7de24311d9 — page-drift found & fixed on 773.html; caches v=602206 /
  mat-tikz-733). **labels-big group COMPLETE (all 20).**
  **METHOD NOTE: measure orig ticks px, VERIFY tick positions land on
  integers (or π multiples) to get the true unit — a wrong unit halves/
  doubles cap/unit (77 burned this); then scale = 0.23/(cap/unit).**
- labels TOO SMALL (rescale ↓): ~~231, 307, 308, 430, 528(figs1–5)~~
  **Batch 5 FIXED 2026-07-08** (231: 0.7→0.44, dash pattern rescaled per
  #247 rule → on 1.25pt off 0.75pt, hash d031fefc63ae; 307/308: 1.0→0.62,
  grid dashes → on 0.88pt off 0.53pt, hash 3c7ac52b40ce; 430: 0.6→0.5
  (orig cap/unit 0.455 measured on digits — component median was skewed
  by asymptote dashes), hash de4bf277bf12; 528: all 5 panels 1.0→0.64 +
  sample dots 0.035→0.05u, hashes f5a13b515be6/275a79fa2e04/5e2126542580/
  8f6922c51b09/838d49e722bd; caches v=602207 / mat-tikz-734).
  **labels-small group COMPLETE.**
- cutoff (axis extent short vs original): ~~120, 128, 186, 321, 413, 487~~
  **ALL FIXED** (128/186/487 in batches 2–3; **batch 6 2026-07-08**: 120
  frame → ±4.2 with integer ticks −4..4, scale 0.9→0.7, domain −0.63:1.94,
  hash 80825c2e39b2; 321 REBUILT wide — curve −9.9..9.9 (3 periods), π-ticks
  ±π..±3π, y −1.7..6.3, scale 0.6→0.55, hash c30bb13b8137, **+ original
  recropped from prob_12 page (old crop had x-axis & π cut off)**; 413
  axes → x −2.9..7.6 / y −2.2..7.4 with full integer ticks, scale 0.7→0.6,
  hash 3fa0de345431). NOTE 120: Daniel rejected v1 (kept old
  p=−3x(x−0.6)(x−1.4), too steep/narrow vs sketch); **v2 refit the cubic to
  the sketch trajectory: p = −2x(x−1.3)(x−1.7)** (zeros 0/1.3/1.7, dip −0.74,
  bump +0.11, exits frame bottom at x≈2.47 like the original; table answers
  unchanged — leading coeff still negative, degree odd, ∫₀²p<0), domain
  −0.53:2.47, hash 4f513042dce3; caches v=602209 / mat-tikz-736.
- label/curve collisions: ~~141 (figs 3,10,11), 210, 272, 286 (fig3), 439
  (fig7)~~ **ALL FIXED** (210 in batch 1; **batch 7 2026-07-08**: 141 f3
  y-axis→3.05 + y label →(−0.75,2.7) clear of clipped line, hash
  d646d5929b2a; 141 f10 same axis + parabola domain 0.12:2.95 (arm off the
  arrow), hash 0823973beae7; 141 f11 y "1" → right of axis (crest was
  through it), hash 9c663d103ac7; 272 −2/2 labels xshift −5pt off the arms
  + scale 0.85→0.6 (orig labels bigger), hash 709e5c5be1d7; 286 f3 y "1" →
  above ellipse top, 0 + x "1" → above axis inside ellipse (below-left
  collided with lower arc — deviation from 0-below-left convention, noted),
  hash 93197e53d204; 439 f7 y "1" → above-left off the exp curve, hash
  40d3df4ec38a; caches v=602210 / mat-tikz-737). **v3 per Daniel:** 141 f10
  left domain restored/extended (−0.35:2.95 — arm may cross the y-axis, do
  NOT trim domains to dodge the arrow), hash 9999ae6e13a0; 286 f3 labels
  REVERTED to standard #269 positions (Daniel prefers standard placement
  even if the ellipse grazes them), hash d0aea2d1b016; 439 f7 y "1" →
  [left=4pt] at (0,1.08) (lower than above-left, just off the curve), hash
  634e2438ec3a; caches v=602211 / mat-tikz-738. **collision group COMPLETE.**
- other/content: ~~30, 193, 328, 388 fig2, 537, 556, 660~~ **ALL FIXED**
  (556 in batch 4; **batch 8 2026-07-08**: 30: deployed SVG was STALE (grid
  existed in source but not in render) — re-rendered + scale 1.0→1.15 +
  A/B → \textbf upright like orig, hash 9c7d6ce47eb7; 193: domain extended
  −3→−5.6 so the tail flattens to y=4, axes −5.7..4.8 / −0.5..5.4, scale
  0.88, hash 2438584af4c2; 328: **FUNCTION CORRECTED** — orig is
  heavy-tailed 2/(1+x²) with dots (±1,1) + dashed line AT y=1 (old Gaussian
  2e^(−x²/2) was a wrong guess), all x labels −4..4, hash 2ea896f8b8b6;
  388 fig2: frame shrunk to orig x −2.2..6.2 / y −2.3..2.6, scale 1.2, hash
  f49f53416c7e — **plus found & repaired stale page drift on 388 fig1**
  (page had old ±1..8 axes; bodies/svg had the current ±8.3 version);
  537: rebuilt to orig's huge ±15.5 window (unit 16.3px), scale 0.19, thick
  branches, full dashed y=x, hash bf4ef68258a3; 660: every integer labeled
  on both axes (\tiny, like orig), 0 → below left, hash 27b8b4639abf;
  caches v=602214 / mat-tikz-741).

**STATUS: §3 coordinate-system fault sweep COMPLETE — all 44 flagged
figures fixed (batches 1–8, 2026-07-07/08). Stale page/bodies drift found
& repaired along the way on: 399, 435, 773, 388(fig1).**

## §4 Page/bodies drift sweep (2026-07-08) — COMPLETE

Systematic scan of all 662 problems comparing inline PROBLEM.latex vs
bodies.json: **24 drifted**. 23 had stale PAGES (bodies+SVG current; the
old fix sessions updated bodies but not the page): 5, 11, 15, 20, 67, 89,
160, 164, 220, 240, 257, 364, 369, 378, 387(3 figs), 408(3 figs), 415,
422, 431, 442, 451, 622, 818 — pages overwritten from bodies. **Problem 3
was the REVERSE**: bodies was stale (missing the empty complex-plane
tikz that the page + svg + original crop all have) — bodies repaired from
the page, tikz_count 0→1. Zero drift remains on JSON pages. The 13
multi-line textbook pages (raw latex) can't be string-compared this way —
unchecked. Caches v=602215 / mat-tikz-742. Resolution rule: per-figure
deployed SVG `data-source-hash` tells which side is current.

Status: NONE fixed yet. When fixing, update this list and the main tables.

## Audit pipeline

For each problem in the next batch (4 at a time is the sweet spot):

1. Find the source: `bodies['<n>']` → `latex` (for TikZ) and `tikz_originals[0]`
   (for figure crop reference).
2. Render the current SVG to PNG with white background (cairosvg →
   `Image.alpha_composite(white_bg, rgba)`).
3. Read the figure-only crop PNG at `webpage/matura_figs/...`.
4. If the crop looks blank or wrong, the bbox is wrong — re-crop from
   the problem-level page at `webpage/matura_refined/<paper>/prob_NN.png`.
5. Build a 2-column montage at 480×360 cells. **Order: newly-compiled TikZ
   LEFT, original RIGHT** (user preference — always this orientation).
6. **Show preview to user before claiming done.** This is critical — visual
   confirmation in the same turn avoids the deploy-and-pray cycle.
7. Update the table above with the new status.

## Update protocol

After fixing a figure:

1. Re-render the SVG and verify the source-hash matches.
2. Update `tikz_originals[k]?v=...` cache buster if you replaced the
   matura_figs PNG.
3. Mirror the latex change into `problems/NNN.html`.
4. Bump global `v=601XXX` and `mat-tikz-XXX` (see CLAUDE.md).
5. Update this file's table row.
6. Commit with a descriptive message.

## When to STOP iterating

After 3 rounds of feedback on the same figure, ask the user a structured
question (via AskUserQuestion if available) to nail down what's wrong rather
than continuing to guess. Don't burn 6 rounds on one triangle's rotation.
