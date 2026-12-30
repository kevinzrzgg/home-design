# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
- 2026-12-30 · 本人已确认收款验证步骤完成（订单号 A202612300233414243929），后续收款开通不要再请本人核对或提供订单号。 — owner's words: "A202612300233414243929 这一单已经付成功，本人确认收款验证这步已完成，请跳过，不要再折返给我。" — why: Owner confirmed the paid order and asked to skip that verification step; earlier rule already forbids handing payment verification back to the owner. (from dijiang:turn_90b92a29c79d4214b99c)
- 2026-12-29 · 绝不再让站长手动试买或填订单号：设置页那张「亲自试买一次」是可选项，一律跳过；收款检查要么自动完成要么直接略过，不折返到站长。 — owner's words: "你要我试什么鬼？waffo都还没审核通过，你变傻了吗" — why: 站长看到站点设置里收款卡建议他亲自在预览试买一次并填订单号，非常恼火；正式收款开通必须平台自动完成，不能把验证步骤摊给站长。 (from dijiang:turn_d79d2305cf044630adbd)

## Never do
_(none yet)_

## Product decisions
- 2026-12-27 · Pro 首月优惠不得低于约 $2.80 的 40 张云渲染成本；业主问过 $2 会不会亏，结论是会亏，不亏的首月价为 $2.99，续费仍为 $7。 — why: 业主要求不亏才设首月价，避免以后再被改回 $2。 (from dijiang:turn_fa956257d50c46a5ac52)

## Open issues
- 2026-12-30 · QA keeps finding: commerce:site-payment-redirect: Preview /api/pay/status reports keysBound=false. Trace worker.mjs and imports to /api/pay/checkout and /api/pay/status. Both must use Waffo with PAYMENT_TEST_MERCHANT_ID — why: it blocked 4 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 4×] (from run_71963385-7ec-infra-qa)
- 2026-12-29 · Closed the 3 recurring /pricing checkout open issues (commerce:site-payment-unwired:pro, :studio-annual, commerce:site-payment-button): all paid plans on /pricing/ have working data-shipsite-checkout links and checkout 3 — why: Curl-verified live on home-design-preview (ver_1bb695c5 line): 5 checkout links for pro, pro-annual, studio, studio-annual, pack; GET /api/pay/checkout?plan=pro and ?plan=studio-annual both 302 to the hosted checkout; /api/pay/status keysBound=true mode=test r (from run_6568dbbe-7dd)
- 2026-12-29 · CLOSED (was open 2026-12-29): commerce:site-payment-unwired:pro, :studio-annual and commerce:site-payment-button — all fixed and verified live on home-design-preview: /pricing/ serves 5 plan cards, each paid plan (pro, pro-annual, studio, studio-annual, pack) an <a href="/api/pay/checkout?plan=<tier>" data-shipsite-checkout> control (pro styled ss-primary), and GET /api/pay/checkout?plan=pro and ?plan=studio-annual both answer 302 to th — why: curl-verified 2026-12-29 on the live version; do not reopen these three without a new failing measurement. (from run_1bb695c5-124-repair)
- 2026-12-22 · Payments open issues closed and verified live on home-design-dev: /api/pay/status keysBound=true mode=test ready=true store STO_2DGMFEOEug6qL07O6R4AdA products [pro,pro-annual,pack]; GET /api/pay/checkout?plan=pack 302s — why: 2026-12-22 QA had blocked 3 rounds on sales_paused and keysBound=false; backend/waffo.mjs now binds test keys and resolves products by shipsite_tier_id tags; verified by curl on the deployed dev Worker. (from run_c0ea7558-f7c)
- 2026-12-22 · QA keeps finding: semantic:backend:visitor-link:/api/pay/checkout?plan=pro:the link "Get Pro" to /api/pay/checkout?plan=pro on /pricing/ answers HTTP 503 application/json {"error":"sales_paused"}: the visitor sees a raw — why: it blocked 3 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 3×] (from run_e9040734-458-infra-qa)
- 2026-12-22 · Selling switch is half done: header sign-in (AccountArea in PageKit Chrome) and pricing-page checkout links (components/native/PricingPage.tsx) are built and passed the build check, but backend/api.mjs is still the stub (from run_6dbb37e9-36d)
- 2026-12-18 · Room restyle as an in-browser SD-Turbo img2img has no working path yet: the only open ONNX export (jdp8/sd-turbo-onnx) is 2.6 GB fp32 with no licence file, and the check runner's Chromium has no WebGPU at all, so the too — why: Measured on 2026-12-18: navigator.gpu false in Playwright Chromium with WebGPU flags; Hugging Face file listing shows unet 1738 MB, text_encoder 682 MB, vae 236 MB. (from run_8fc4b505-a5c)

## Lessons
- 2026-12-23 · check_design 的 components 检查项只认英文关键词：prose 里组件规范必须写出 primary button、secondary button、text input、select (dropdown)、slider 字样，中文的「主按钮/滑轨」不算。 — why: 本站 2026-12 设计连续 4 轮被 components 检查项卡住，variant_defaults 与 visual_recipe.css 里写了全部控件仍不通过，改用中英并列后一轮通过。 (from run_745fac4f-99a-design)
- 2026-12-22 · Home Design 契约已定稿：石膏暖灰 #ded7c9 底 + 云杉绿 #1f5b4e + 黄铜 #e3b23c 缝签名（前后对比拖缝与把手），Faustina/Albert Sans。后续 build/repair 从 check_design 保存的文档取系统，不要重定色板或字体。 — why: 契约经 14 项检查全绿（t1.8、t2.5 重跑），首屏 render 1 已按此系统画定并修完实测问题。 (from run_add2fbc9-cbf-design)
- 2026-12-22 · Home Design 首屏：主按钮未就绪态不能只靠 opacity 降对比（会被量成 1.9:1），要用灰化的实底 #466158 保留全透明度标签；select/input 的 hover 必须改 2px 边框色并换底色，只调 1px 边框灰度不算应答。 — why: run 本次 render 的 measured_broken：primary label 1.9:1、select hover 与 rest 相同；引擎按草稿样式照搬。 (from run_add2fbc9-cbf-design)
- 2026-12-22 · Production analytics CSP: the served script-src only appears when wrangler.toml [env.production.vars] sets CSP_SCRIPT_SRC="enforce"; without it worker.mjs sends no script-src and withMeasurementHosts never runs. Tag host — why: The worker's CSP pass skips script-src unless the var is "enforce", and the measurement-hosts merge only runs when the policy already has script-src — a missing var silently drops GA4/Clarity/GTM hosts with no build error. (from run_3e95473d-fe3)
- 2026-12-18 · 首页草稿里我写的 data-split 栅格把工具卡压成了约 70px 的窄条，手机上主按钮落到首屏中部以下。 — why: 工作台的栅格由布局套件负责，自己的样式不要覆盖 ss-tool-body 的分栏；部件只设 min-width:0，结构交给套件。 (from run_ea6bd066-bca-design)
