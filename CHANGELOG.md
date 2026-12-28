## [0.31.3](https://github.com/andysolomon/arc-skill-eval/compare/v0.31.2...v0.31.3) (2026-12-28)

### Bug Fixes

* **deps:** bump the pi group with 8 updates ([#281](https://github.com/andysolomon/arc-skill-eval/issues/281)) ([77a5910](https://github.com/andysolomon/arc-skill-eval/commit/77a5910da1092b488c458e7a3332d05dbd95c416))
* **evals:** show the judge every file the agent changed ([39bab3a](https://github.com/andysolomon/arc-skill-eval/commit/39bab3a4b4afe94a838ced86f87afc2ce7d40395))
* **runtime:** pass the reasoning effort through to Claude Code ([082cd92](https://github.com/andysolomon/arc-skill-eval/commit/082cd926fa33c71ca4741c92332b18558dba224b))

## [0.31.2](https://github.com/andysolomon/arc-skill-eval/compare/v0.31.1...v0.31.2) (2026-12-20)

### Bug Fixes

* **evals:** count a case as passed by one rule in every view ([28cbc07](https://github.com/andysolomon/arc-skill-eval/commit/28cbc07551714a2436820f3361371bce2a6666f4))

## [0.31.1](https://github.com/andysolomon/arc-skill-eval/compare/v0.31.0...v0.31.1) (2026-12-17)

### Bug Fixes

* **runtime:** preserve agent-created skills, capture Claude cost, track Skill/Bash usage, and isolate Pi packages ([1f9e2d5](https://github.com/andysolomon/arc-skill-eval/commit/1f9e2d51713eed353ff59055cae2ce06f0c65d5a))

## [0.31.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.30.0...v0.31.0) (2026-12-16)

### Features

* **ablate:** add built-in ablation mode with preregistration, ceiling detection, and audit fixture skip ([7f06fd3](https://github.com/andysolomon/arc-skill-eval/commit/7f06fd3133bd5c5268c18e1da29053dfdc0e5ddd))
* **calibrate:** add judge calibration from human-labeled feedback.json ([ec2555a](https://github.com/andysolomon/arc-skill-eval/commit/ec2555aa4c13f0baca6342f99700ab3a4f377a8d))
* **grade:** un-batch LLM judge calls and pass scoped task/workspace context ([1a8950b](https://github.com/andysolomon/arc-skill-eval/commit/1a8950b11aa28ff23bfbb030396293ca422f59e9))
* **observability:** CLI trace parity, benchmark cost/time deltas, and skill file usage report ([e31a89b](https://github.com/andysolomon/arc-skill-eval/commit/e31a89b74ad9a04942cf91c84be9bd774c9d1be8))

## [0.30.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.29.4...v0.30.0) (2026-12-16)

### Features

* **cli:** preflight default model, gate audit by severity, expose replay runtime ([1256b36](https://github.com/andysolomon/arc-skill-eval/commit/1256b36e7c662c939e73b90e0f4d0c7bc9eaef12))

### Bug Fixes

* **deps:** bump the pi group with 8 updates ([#263](https://github.com/andysolomon/arc-skill-eval/issues/263)) ([65bb189](https://github.com/andysolomon/arc-skill-eval/commit/65bb189b8c73afd8ff841b77913c1ac8eff95ccb))
* **deps:** bump the pi group with 8 updates ([#264](https://github.com/andysolomon/arc-skill-eval/issues/264)) ([e91b2df](https://github.com/andysolomon/arc-skill-eval/commit/e91b2dfe27dfc2e4bc6851771006a80d5a063bfc))
* **deps:** bump the pi group with 8 updates ([#265](https://github.com/andysolomon/arc-skill-eval/issues/265)) ([85ca13a](https://github.com/andysolomon/arc-skill-eval/commit/85ca13a75a6b2615363ad82e77c861f5ce135453))
* **deps:** bump the pi group with 8 updates ([#266](https://github.com/andysolomon/arc-skill-eval/issues/266)) ([c7125da](https://github.com/andysolomon/arc-skill-eval/commit/c7125da08140b78e168d9ad78f94da5ec6506edc))
* **deps:** bump the pi group with 8 updates ([#267](https://github.com/andysolomon/arc-skill-eval/issues/267)) ([21aa709](https://github.com/andysolomon/arc-skill-eval/commit/21aa70998f4ad29032cadfa09338bcfccf86faa6))

## [0.29.4](https://github.com/andysolomon/arc-skill-eval/compare/v0.29.3...v0.29.4) (2026-11-24)

### Bug Fixes

* **copilot:** read the final answer from assistant.message events ([8ef0699](https://github.com/andysolomon/arc-skill-eval/commit/8ef0699b8aef867458612fa96613cf22fdb84aea))

## [0.29.3](https://github.com/andysolomon/arc-skill-eval/compare/v0.29.2...v0.29.3) (2026-11-24)

### Bug Fixes

* parse provider/model:thinking with one library parser ([a6b5607](https://github.com/andysolomon/arc-skill-eval/commit/a6b560738dbb0c1e41f1d8dd048f17521a71aad3))

## [0.29.2](https://github.com/andysolomon/arc-skill-eval/compare/v0.29.1...v0.29.2) (2026-11-24)

### Bug Fixes

* **tui:** draw every screen in one terminal-sized frame ([a89e857](https://github.com/andysolomon/arc-skill-eval/commit/a89e8574efe1e6056ee8d43bbb07486b3e2885bd))

## [0.29.1](https://github.com/andysolomon/arc-skill-eval/compare/v0.29.0...v0.29.1) (2026-11-24)

### Bug Fixes

* **evals:** reject mustPass and severity on script assertions ([1614ff8](https://github.com/andysolomon/arc-skill-eval/commit/1614ff8648e96c8bb6a230ddd1759d4503c69330))

## [0.29.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.28.0...v0.29.0) (2026-11-23)

### Features

* check the eval suite itself, not only the skill ([0d90f58](https://github.com/andysolomon/arc-skill-eval/commit/0d90f582f17d2e912f2610991ee36e534bb3c495))
* **skills:** add arc-maintaining-evals and teach the bundled skills the suite checks ([5684ed3](https://github.com/andysolomon/arc-skill-eval/commit/5684ed39f05f6074b78baba1d4d23f2948e2af17))

## [0.28.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.27.1...v0.28.0) (2026-11-23)

### Features

* **run:** add --concurrency to run cases in parallel ([ff1c1d2](https://github.com/andysolomon/arc-skill-eval/commit/ff1c1d26e6129b9f05f7589062111e8817d3596c))

## [0.27.1](https://github.com/andysolomon/arc-skill-eval/compare/v0.27.0...v0.27.1) (2026-11-23)

### Bug Fixes

* **cli:** print per-command help, add --version, list --case-timeout in usage ([ae406f3](https://github.com/andysolomon/arc-skill-eval/commit/ae406f32675de6ee9c27aa6728fcdf0130162d96))
* **daemon:** answer only the web app and keep paths inside the chosen workspace ([f3b3bc2](https://github.com/andysolomon/arc-skill-eval/commit/f3b3bc2de2040c5db5a77167e6086861d4a4f317))
* **evals:** match tool names in behavior assertions without regard to case ([e7980a7](https://github.com/andysolomon/arc-skill-eval/commit/e7980a76cede08ee34d974e9ec4cbe1bfb5b0309))
* **skills:** anchor arc-running-evals command checks to the command word ([e0fb13e](https://github.com/andysolomon/arc-skill-eval/commit/e0fb13ef02d12980ef44ae684c84e398c1743bda))
* **skills:** say which assertions can be soft in arc-creating-evals ([0c0f59a](https://github.com/andysolomon/arc-skill-eval/commit/0c0f59af27041b997ce4a7153c8ffa4aee77b9dc))
* **skills:** teach assertions and fixture setup that match what the runner does ([22cb4f7](https://github.com/andysolomon/arc-skill-eval/commit/22cb4f7a939e4b9ee038a64d1f9a14ed08b76442))
* **tokens:** emit the JavaScript the package exports ([72de0e1](https://github.com/andysolomon/arc-skill-eval/commit/72de0e19859398be2700e027e5b768044242237f))
* **tui:** accept pasted text in the filter and the feedback note ([e56a4cd](https://github.com/andysolomon/arc-skill-eval/commit/e56a4cd41734983ce910827042d9b7b2cc9e6abc))
* **tui:** draw overlays over the whole screen ([ecf887b](https://github.com/andysolomon/arc-skill-eval/commit/ecf887b0815c56ea44d766d4e6ec2a41d7ee168e))
* **tui:** fit the help overlay and the case title in an 80x24 terminal ([331db62](https://github.com/andysolomon/arc-skill-eval/commit/331db62bca260ff5d4959e558ebf5b161347feae))
* **tui:** flag a case with an unreadable grading.json instead of crashing ([dfc7d62](https://github.com/andysolomon/arc-skill-eval/commit/dfc7d62690ccc16cae62a25220fa93f7dd6743b0))
* **tui:** give the side panels whole-row heights ([22a2e0e](https://github.com/andysolomon/arc-skill-eval/commit/22a2e0e57686bd8c335d594130d4e873d60a517e))
* **tui:** honor NO_COLOR and draw ASCII borders under ARC_TUI_ASCII ([62868e1](https://github.com/andysolomon/arc-skill-eval/commit/62868e1ad85a487cd918be42525ff1f63b7ff466))
* **tui:** keep earlier case results after a single-case re-run ([df2b780](https://github.com/andysolomon/arc-skill-eval/commit/df2b780467dcd02e78dea5672c7c208cb2e6c121))
* **tui:** refuse a feedback note for a skill with no runs ([b2be330](https://github.com/andysolomon/arc-skill-eval/commit/b2be33074221184bff786718f0779c9a489e6944))
* **tui:** reset the run console clock for each run ([c08b456](https://github.com/andysolomon/arc-skill-eval/commit/c08b45679ff6d7b69d54096e056caf905094b697))
* **tui:** show an empty filtered view instead of "No eval runs found" ([b003ae2](https://github.com/andysolomon/arc-skill-eval/commit/b003ae2b9d523f21e86358794d29a34df0ad286a))
* **tui:** stop the run when esc closes the run console ([7b99dd9](https://github.com/andysolomon/arc-skill-eval/commit/7b99dd99b835ee3318af0b05fe0a4cd3b51c400d))
* **web:** apply Review feedback with improve --apply ([e1fd82d](https://github.com/andysolomon/arc-skill-eval/commit/e1fd82d51958d733219d35f4846ea661bacabb5d))
* **web:** keep hosted imported runs across a reload ([b16b76c](https://github.com/andysolomon/arc-skill-eval/commit/b16b76cdacccf2d96235629783b3ce3ec4b67347))
* **web:** run evals through the daemon with live progress and cancel ([5977a77](https://github.com/andysolomon/arc-skill-eval/commit/5977a77b5a55d02508dbe2c63cebddfff6854f61))
* **web:** write Create suites to the skill's evals folder without losing fields ([3318aa1](https://github.com/andysolomon/arc-skill-eval/commit/3318aa1c6b9ddda07ff61d03f6f0b5c13780a9d6))

## [0.27.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.26.1...v0.27.0) (2026-11-22)

### Features

* **cli:** add --json to every command and an install-skills command ([f92d844](https://github.com/andysolomon/arc-skill-eval/commit/f92d844a5407a66f1ca82e774a190cc43fd12659))
* **run:** stop hung cases, cancel with Ctrl-C, and stop leaking temp dirs ([c7ed3f9](https://github.com/andysolomon/arc-skill-eval/commit/c7ed3f9880ae29529937ca77e8449982cd511456))
* **skills:** add arc-evals-lite, a CLI-free skill for creating and running evals ([e43857e](https://github.com/andysolomon/arc-skill-eval/commit/e43857e498ba58bdf09b8d5cb8ac006e02bc1e2f))
* **skills:** add arc-running-evals skill for running suites from any harness ([fced620](https://github.com/andysolomon/arc-skill-eval/commit/fced6205979f7421f6e51701298f4c62f29cc06c))
* **web:** port browse section to Foldkit ([0de2916](https://github.com/andysolomon/arc-skill-eval/commit/0de2916701380671b8d954eb9705fd3222d40bce))
* **web:** port create section to Foldkit ([53ce222](https://github.com/andysolomon/arc-skill-eval/commit/53ce222f85a16b25ce00e5381f816765de48861c))
* **web:** port learn section to Foldkit ([5c51a6f](https://github.com/andysolomon/arc-skill-eval/commit/5c51a6f4f37cac2f20b272517791fd91bcba4aa6))
* **web:** port review section to Foldkit ([03327a1](https://github.com/andysolomon/arc-skill-eval/commit/03327a1f86514770be143603b31b1c512b496e9b))
* **web:** port run section to Foldkit ([40bb831](https://github.com/andysolomon/arc-skill-eval/commit/40bb831ccb08296221475dcc5f466a30ab5eca59))
* **web:** rewrite the web app in Foldkit ([3a0a84b](https://github.com/andysolomon/arc-skill-eval/commit/3a0a84b970d6d589491ef16cc0957e0c0540ff9a))

### Bug Fixes

* build dist on git installs so consumers can install from GitHub ([e1185ac](https://github.com/andysolomon/arc-skill-eval/commit/e1185ac3eb0d276da7ec971b6576d087edf6313b))
* **runtime:** capture streamed runtime events in linear space ([e5d5585](https://github.com/andysolomon/arc-skill-eval/commit/e5d55856c84d5111686d31429b940520e6c2dc1e)), closes [#237](https://github.com/andysolomon/arc-skill-eval/issues/237)
* **runtime:** move to Pi SDK 1.x and diagnose model failures once ([3756679](https://github.com/andysolomon/arc-skill-eval/commit/37566799cb72ba652a012ca72d3c8cdf60a76d46)), closes [#238](https://github.com/andysolomon/arc-skill-eval/issues/238)
* **sandbox:** route read/write/edit through the just-bash filesystem ([cd33946](https://github.com/andysolomon/arc-skill-eval/commit/cd339464997b46c6813264170f33a62c9a4c2519)), closes [#236](https://github.com/andysolomon/arc-skill-eval/issues/236)
* **skills:** repair arc-evals-lite checks and fill gaps in its instructions ([9532776](https://github.com/andysolomon/arc-skill-eval/commit/95327765fb53f89d255df7ee3b4ba8ad89acb79d))
* **web:** handle database upgrades and enforce test and type checks in CI ([7bc173e](https://github.com/andysolomon/arc-skill-eval/commit/7bc173e32c75940a74099f46246105178e647a81))

## [0.26.1](https://github.com/andysolomon/arc-skill-eval/compare/v0.26.0...v0.26.1) (2026-07-26)

### Bug Fixes

* **web:** recover the folder picker from an unlistable initial path ([#233](https://github.com/andysolomon/arc-skill-eval/issues/233)) ([d13f866](https://github.com/andysolomon/arc-skill-eval/commit/d13f86675a876f5b9ff56d4fab53e26750ca99f8))

## [0.26.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.25.0...v0.26.0) (2026-07-25)

### Features

* **evals:** scored judges with rubric threshold (.atLeast) ([#231](https://github.com/andysolomon/arc-skill-eval/issues/231)) ([8847c4f](https://github.com/andysolomon/arc-skill-eval/commit/8847c4f6d3a42a172674297e872e480e41c9f254))

## [0.25.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.24.0...v0.25.0) (2026-07-25)

### Features

* **evals:** add fixture-relative dataset loaders for builder fan-out ([#228](https://github.com/andysolomon/arc-skill-eval/issues/228)) ([a0077ac](https://github.com/andysolomon/arc-skill-eval/commit/a0077ac0bab4e6cc2cb449f18ee48c0f19023332))

## [0.24.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.23.0...v0.24.0) (2026-07-25)

### Features

* **web:** add "Advanced: typed builder" callout to the Learn create chapter ([#226](https://github.com/andysolomon/arc-skill-eval/issues/226)) ([de30365](https://github.com/andysolomon/arc-skill-eval/commit/de30365c5db1eedef2e345bd89fa3c490720b83f))

## [0.23.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.22.0...v0.23.0) (2026-07-25)

### Features

* **cli:** add `emit` command to compile typed suites to evals.json ([#225](https://github.com/andysolomon/arc-skill-eval/issues/225)) ([1ec34b3](https://github.com/andysolomon/arc-skill-eval/commit/1ec34b365f66407a6a5be0dd4152e21e9f71b196))

## [0.22.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.21.0...v0.22.0) (2026-07-25)

### Features

* **evals:** typed defineSkillEval authoring builder ([#224](https://github.com/andysolomon/arc-skill-eval/issues/224)) ([f0d6f5d](https://github.com/andysolomon/arc-skill-eval/commit/f0d6f5d36a017997268f1b24508b48fa2f20020d))

## [0.21.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.20.0...v0.21.0) (2026-07-25)

### Features

* **evals:** trace-aware behavior/safety grading, soft severity, file-absent ([#223](https://github.com/andysolomon/arc-skill-eval/issues/223)) ([942044e](https://github.com/andysolomon/arc-skill-eval/commit/942044e332000864779562e1badc8ca4a04ad23a))

## [0.20.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.19.0...v0.20.0) (2026-07-24)

### Features

* **runtime:** add CLI harness adapters with BYOK via --runtime ([11a0285](https://github.com/andysolomon/arc-skill-eval/commit/11a028589ff4b4f92b5e589f0fd1482d14654ac0))

## [0.19.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.18.0...v0.19.0) (2026-07-24)

### Features

* **web:** create-wizard LLM assist, evals highlight, and favorites cleanup ([#221](https://github.com/andysolomon/arc-skill-eval/issues/221)) ([143f40e](https://github.com/andysolomon/arc-skill-eval/commit/143f40e30c8e1ef467686d9c25e48e8433232c14))

## [0.18.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.17.1...v0.18.0) (2026-07-23)

### Features

* **web:** design system, learn rebuild, and localhost daemon integration ([#220](https://github.com/andysolomon/arc-skill-eval/issues/220)) ([b56e5df](https://github.com/andysolomon/arc-skill-eval/commit/b56e5df86393c0fe453a1ab861f18f9742780387))

## [0.17.1](https://github.com/andysolomon/arc-skill-eval/compare/v0.17.0...v0.17.1) (2026-07-22)

### Bug Fixes

* **web:** emit tokens as runtime :root vars (not Tailwind [@theme](https://github.com/theme) tokens) ([#219](https://github.com/andysolomon/arc-skill-eval/issues/219)) ([e420391](https://github.com/andysolomon/arc-skill-eval/commit/e4203915466acce2f2beb56d245d0204dc174be9))

## [0.17.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.16.0...v0.17.0) (2026-07-22)

### Features

* **web:** add Vercel config + CI + Playwright smoke for hosted deploy ([#218](https://github.com/andysolomon/arc-skill-eval/issues/218)) ([72d2c93](https://github.com/andysolomon/arc-skill-eval/commit/72d2c93005750fe91986bad470407d630e0c4221)), closes [#203](https://github.com/andysolomon/arc-skill-eval/issues/203)

## [0.16.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.15.0...v0.16.0) (2026-07-22)

### Features

* **web:** wire browse section to localhost daemon artifacts ([#216](https://github.com/andysolomon/arc-skill-eval/issues/216)) ([04a41db](https://github.com/andysolomon/arc-skill-eval/commit/04a41db6f239f1a65e65d44e285024020d7f2a8f)), closes [#201](https://github.com/andysolomon/arc-skill-eval/issues/201)

## [0.15.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.14.0...v0.15.0) (2026-07-22)

### Features

* **web:** wire review section to localhost daemon (--apply) ([#215](https://github.com/andysolomon/arc-skill-eval/issues/215)) ([25e6fcc](https://github.com/andysolomon/arc-skill-eval/commit/25e6fcc3eaf57ac8ffe7861c97eef903f07fb3e0)), closes [#200](https://github.com/andysolomon/arc-skill-eval/issues/200)

## [0.14.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.13.0...v0.14.0) (2026-07-22)

### Features

* **web:** wire create section to localhost daemon ([#214](https://github.com/andysolomon/arc-skill-eval/issues/214)) ([2f18e59](https://github.com/andysolomon/arc-skill-eval/commit/2f18e59c6c7630321ebb107567f7db2fd8ad88a2)), closes [#199](https://github.com/andysolomon/arc-skill-eval/issues/199)

## [0.13.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.12.0...v0.13.0) (2026-07-22)

### Features

* **web:** wire run section to localhost daemon ([#213](https://github.com/andysolomon/arc-skill-eval/issues/213)) ([b612551](https://github.com/andysolomon/arc-skill-eval/commit/b6125513fdcd5aa6f717f8eb4a338813723b6c90)), closes [#212](https://github.com/andysolomon/arc-skill-eval/issues/212) [#198](https://github.com/andysolomon/arc-skill-eval/issues/198)

## [0.12.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.11.0...v0.12.0) (2026-07-22)

### Features

* **web:** add workspace-picker CLI companion dev daemon ([#212](https://github.com/andysolomon/arc-skill-eval/issues/212)) ([ff20a32](https://github.com/andysolomon/arc-skill-eval/commit/ff20a3236a6d9491b13b2197a9f1c1730d63d66b)), closes [#199](https://github.com/andysolomon/arc-skill-eval/issues/199) [#197](https://github.com/andysolomon/arc-skill-eval/issues/197)

## [0.11.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.10.0...v0.11.0) (2026-07-22)

### Features

* **web:** add learn section (hosted variant + MDX runtime) ([#211](https://github.com/andysolomon/arc-skill-eval/issues/211)) ([576b947](https://github.com/andysolomon/arc-skill-eval/commit/576b94751fbe0259e10ec4f6431293213f88b67f)), closes [#202](https://github.com/andysolomon/arc-skill-eval/issues/202) [#196](https://github.com/andysolomon/arc-skill-eval/issues/196)

## [0.10.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.9.0...v0.10.0) (2026-07-22)

### Features

* **web:** add create section (hosted variant wizard) ([#210](https://github.com/andysolomon/arc-skill-eval/issues/210)) ([5093fc9](https://github.com/andysolomon/arc-skill-eval/commit/5093fc936165162c3e9ffc3d76d410f47ab00778)), closes [#195](https://github.com/andysolomon/arc-skill-eval/issues/195)

## [0.9.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.8.0...v0.9.0) (2026-07-22)

### Features

* **web:** add run section (hosted variant stub) ([#209](https://github.com/andysolomon/arc-skill-eval/issues/209)) ([f5ebedb](https://github.com/andysolomon/arc-skill-eval/commit/f5ebedb2bc8de4fc6c6dc94c56eec16d1f1146b0)), closes [#194](https://github.com/andysolomon/arc-skill-eval/issues/194)

## [0.8.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.7.0...v0.8.0) (2026-07-22)

### Features

* **web:** add browse section (hosted variant) ([#208](https://github.com/andysolomon/arc-skill-eval/issues/208)) ([48485a5](https://github.com/andysolomon/arc-skill-eval/commit/48485a50c2f53b0acdc300e1f2f5c39f3b0a476e)), closes [#193](https://github.com/andysolomon/arc-skill-eval/issues/193)

## [0.7.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.6.0...v0.7.0) (2026-07-22)

### Features

* **web:** add review section (hosted variant) ([#207](https://github.com/andysolomon/arc-skill-eval/issues/207)) ([7442a0e](https://github.com/andysolomon/arc-skill-eval/commit/7442a0e4e313e912b3506fb8bbe62be9fdecd6d4)), closes [#200](https://github.com/andysolomon/arc-skill-eval/issues/200) [#192](https://github.com/andysolomon/arc-skill-eval/issues/192)

## [0.6.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.5.0...v0.6.0) (2026-07-22)

### Features

* **web:** add section primitives library (Column, Kicker, EmptyState, ...) ([#206](https://github.com/andysolomon/arc-skill-eval/issues/206)) ([164439b](https://github.com/andysolomon/arc-skill-eval/commit/164439b0feba8c6f54fd5565a0eae1a1f71f04c0)), closes [#primitives](https://github.com/andysolomon/arc-skill-eval/issues/primitives) [#191](https://github.com/andysolomon/arc-skill-eval/issues/191)

## [0.5.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.4.0...v0.5.0) (2026-07-22)

### Features

* **web:** wire IndexedDB persistence (preferences, feedback, improvePlans, learnProgress) ([#205](https://github.com/andysolomon/arc-skill-eval/issues/205)) ([a332caf](https://github.com/andysolomon/arc-skill-eval/commit/a332cafa1cfc7243840617aaf0696d85784ec240)), closes [#190](https://github.com/andysolomon/arc-skill-eval/issues/190)

## [0.4.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.3.0...v0.4.0) (2026-07-22)

### Features

* **tokens:** extract shared design token package ([#177](https://github.com/andysolomon/arc-skill-eval/issues/177)) ([75e961a](https://github.com/andysolomon/arc-skill-eval/commit/75e961a37b055ca94d25567e185544976d93cb28)), closes [#165](https://github.com/andysolomon/arc-skill-eval/issues/165)
* **web:** scaffold web/ with Vite + React 18 + Tailwind v4 + @arc-skill-eval/tokens ([#204](https://github.com/andysolomon/arc-skill-eval/issues/204)) ([24154c8](https://github.com/andysolomon/arc-skill-eval/commit/24154c8128e1570afd687dacbfe6e4cc73c8384d)), closes [#189](https://github.com/andysolomon/arc-skill-eval/issues/189)

## [0.3.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.2.0...v0.3.0) (2026-07-19)

### Features

* replace run-case contract tunnel with eval-native runtime input ([#153](https://github.com/andysolomon/arc-skill-eval/issues/153)) ([5619a6e](https://github.com/andysolomon/arc-skill-eval/commit/5619a6e3de8e741970cedb8d0435dbfdb9c54a97)), closes [#146](https://github.com/andysolomon/arc-skill-eval/issues/146)

### Bug Fixes

* harden npm publish and start arc-conventional-commits pilot ([#154](https://github.com/andysolomon/arc-skill-eval/issues/154)) ([a63889c](https://github.com/andysolomon/arc-skill-eval/commit/a63889c3b233a77c0e6d8b2fc34d04bbd1451f83))

## [0.2.0](https://github.com/andysolomon/arc-skill-eval/compare/v0.1.0...v0.2.0) (2026-07-04)

### Features

* add compare run variants ([#24](https://github.com/andysolomon/arc-skill-eval/issues/24)) ([603ade8](https://github.com/andysolomon/arc-skill-eval/commit/603ade877c72f19d1a503a74dfb62072a17e7a0f))
* add context loadout conflict mode ([#28](https://github.com/andysolomon/arc-skill-eval/issues/28)) ([800c3ef](https://github.com/andysolomon/arc-skill-eval/commit/800c3ef030a4491e19caa1ced8cfaac6b3eaf2d6))
* add deterministic skill audit command ([15d0e38](https://github.com/andysolomon/arc-skill-eval/commit/15d0e38380c08e5cade78898810a705c21e70d06))
* add explicit eval domain model ([#23](https://github.com/andysolomon/arc-skill-eval/issues/23)) ([04e62be](https://github.com/andysolomon/arc-skill-eval/commit/04e62be583f589d9beeb533a1270b3fe6c5ddec4))
* add guided eval creation mode ([717fc81](https://github.com/andysolomon/arc-skill-eval/commit/717fc8147b9c33b7913dd587c7e969fdd2023850))
* add init runtime command ([0aafcd7](https://github.com/andysolomon/arc-skill-eval/commit/0aafcd79bb24a69d49aa55d624783924b14942c5)), closes [#40](https://github.com/andysolomon/arc-skill-eval/issues/40)
* add interactive guided create flow ([24d1ce8](https://github.com/andysolomon/arc-skill-eval/commit/24d1ce8e9f8d0077113029d16eedb308d75304bf)), closes [#53](https://github.com/andysolomon/arc-skill-eval/issues/53)
* add iteration output layout ([#26](https://github.com/andysolomon/arc-skill-eval/issues/26)) ([182bfd3](https://github.com/andysolomon/arc-skill-eval/commit/182bfd3b7dbe5ad16330f4ea680af121856812f7))
* add model selection flags for eval runs ([e260dc4](https://github.com/andysolomon/arc-skill-eval/commit/e260dc4c2298e934a17ce151f4fd8a5e3220966f))
* add provider-neutral observability sinks (W-000002) ([066efe0](https://github.com/andysolomon/arc-skill-eval/commit/066efe07ca7bdbf4cc582ce5e7fae839d2c1dc0e)), closes [#30](https://github.com/andysolomon/arc-skill-eval/issues/30)
* add response usage and observability artifacts ([#27](https://github.com/andysolomon/arc-skill-eval/issues/27)) ([9e8058f](https://github.com/andysolomon/arc-skill-eval/commit/9e8058fb2b7e7804a097b78466e5e287366c9e4d))
* add static eval review reports ([508b866](https://github.com/andysolomon/arc-skill-eval/commit/508b8662083d1ee3fa46990d477d6c50932a8842)), closes [#41](https://github.com/andysolomon/arc-skill-eval/issues/41)
* **cli:** add interactive browse TUI run browser ([0342aab](https://github.com/andysolomon/arc-skill-eval/commit/0342aab829395311c8222ac8c6e9b1002a783ab5))
* **cli:** add W-000012 CLI golden parity cases ([#9](https://github.com/andysolomon/arc-skill-eval/issues/9)) ([5e6918f](https://github.com/andysolomon/arc-skill-eval/commit/5e6918ffa7a835069b27338360436f474678b8c8))
* **cli:** apply the winning description to SKILL.md safely (W-000038) ([#125](https://github.com/andysolomon/arc-skill-eval/issues/125)) ([9f30fe0](https://github.com/andysolomon/arc-skill-eval/commit/9f30fe0ef014ee6d65b93875b7c484228787bca9)), closes [#120](https://github.com/andysolomon/arc-skill-eval/issues/120)
* **cli:** browse v4 — in-pane cursor, scrolling, windowing, `r` re-run ([#62](https://github.com/andysolomon/arc-skill-eval/issues/62)) ([9aa7a37](https://github.com/andysolomon/arc-skill-eval/commit/9aa7a3728c4dc12edee514a31b1fd29861542d41)), closes [#60](https://github.com/andysolomon/arc-skill-eval/issues/60)
* **cli:** implement W-000011 library-backed commands ([#8](https://github.com/andysolomon/arc-skill-eval/issues/8)) ([9cf3cd3](https://github.com/andysolomon/arc-skill-eval/commit/9cf3cd3d9d478a013737f3cf3275962352146277))
* **cli:** iterative description optimization with a held-out split (W-000037) ([#124](https://github.com/andysolomon/arc-skill-eval/issues/124)) ([776ed7a](https://github.com/andysolomon/arc-skill-eval/commit/776ed7a05660290e424291b518bf9741dc8e08d9)), closes [#119](https://github.com/andysolomon/arc-skill-eval/issues/119)
* **cli:** optimize-description --generate-only writes a reviewed routing eval set (W-000035) ([#122](https://github.com/andysolomon/arc-skill-eval/issues/122)) ([6d34e6c](https://github.com/andysolomon/arc-skill-eval/commit/6d34e6ce99a01fc0da83ef3a3d1b53484bd5f796)), closes [#117](https://github.com/andysolomon/arc-skill-eval/issues/117)
* **cli:** package a validated skill into a distributable artifact (W-000043) ([#132](https://github.com/andysolomon/arc-skill-eval/issues/132)) ([2a5be17](https://github.com/andysolomon/arc-skill-eval/commit/2a5be1789d783982f1408eddb6f969ff6831996a)), closes [#130](https://github.com/andysolomon/arc-skill-eval/issues/130)
* **cli:** score skill descriptions against the routing eval set (W-000036) ([#123](https://github.com/andysolomon/arc-skill-eval/issues/123)) ([f0318ca](https://github.com/andysolomon/arc-skill-eval/commit/f0318ca0b8e138a91e6939d3ebe1cb091057710b)), closes [#118](https://github.com/andysolomon/arc-skill-eval/issues/118)
* **contracts:** normalize skill eval contracts ([72af9c0](https://github.com/andysolomon/arc-skill-eval/commit/72af9c097e18a776c98f940f15f0dd91e2550c2e))
* define guided eval designer schema ([f47a39b](https://github.com/andysolomon/arc-skill-eval/commit/f47a39bf05d587daedb644214ddf8d2cd4b17f90)), closes [#51](https://github.com/andysolomon/arc-skill-eval/issues/51)
* **docs:** add Starlight docs site ([1b1fb76](https://github.com/andysolomon/arc-skill-eval/commit/1b1fb76bc8555cf24a71e42d3db4009862e9ef3e))
* **eval:** add just-bash sandbox execution path ([#90](https://github.com/andysolomon/arc-skill-eval/issues/90)) ([6c8490f](https://github.com/andysolomon/arc-skill-eval/commit/6c8490f9362367d7e73a1295b517fe371722ac01)), closes [#72](https://github.com/andysolomon/arc-skill-eval/issues/72)
* **eval:** add Laminar CLI/env opt-in ([#94](https://github.com/andysolomon/arc-skill-eval/issues/94)) ([e3a9073](https://github.com/andysolomon/arc-skill-eval/commit/e3a9073cec8112fe87a3ce6d509892a74efa8493)), closes [#31](https://github.com/andysolomon/arc-skill-eval/issues/31)
* **eval:** add Laminar observability exporter ([#93](https://github.com/andysolomon/arc-skill-eval/issues/93)) ([e17b86f](https://github.com/andysolomon/arc-skill-eval/commit/e17b86f14a6f79dc699b3e4ddb8d446b75484d59)), closes [#32](https://github.com/andysolomon/arc-skill-eval/issues/32)
* **eval:** add sandbox selection to eval schema and CLI ([#89](https://github.com/andysolomon/arc-skill-eval/issues/89)) ([3da32c5](https://github.com/andysolomon/arc-skill-eval/commit/3da32c51c6dd5807b21b99ce75c6b16742b8fe00)), closes [#74](https://github.com/andysolomon/arc-skill-eval/issues/74)
* **eval:** mock npm/npx/git in the just-bash sandbox ([#91](https://github.com/andysolomon/arc-skill-eval/issues/91)) ([a0bc716](https://github.com/andysolomon/arc-skill-eval/commit/a0bc7168a703efcdb1bf9c180eedfcf50c44e3e2)), closes [#73](https://github.com/andysolomon/arc-skill-eval/issues/73)
* **eval:** report Laminar runs via the Evaluations API ([#102](https://github.com/andysolomon/arc-skill-eval/issues/102)) ([fa27a1b](https://github.com/andysolomon/arc-skill-eval/commit/fa27a1bbb206c2cc5888a40a18b5770a1ddf43a1))
* **evals,tui:** persist judge model in grading.json; add browse re-run-with-options ([#69](https://github.com/andysolomon/arc-skill-eval/issues/69)) ([45c8f15](https://github.com/andysolomon/arc-skill-eval/commit/45c8f15a7aaf0fa57fce5c64e6560c8122d20c55))
* **evals:** M1 — Anthropic evals/evals.json types, loader, discovery ([#15](https://github.com/andysolomon/arc-skill-eval/issues/15)) ([5c3d4d8](https://github.com/andysolomon/arc-skill-eval/commit/5c3d4d8b0b446fd7ab460b4c9df5d48db13a5c90))
* **evals:** M2A — case runner wraps Pi SDK with skill attached ([#16](https://github.com/andysolomon/arc-skill-eval/issues/16)) ([d429dfe](https://github.com/andysolomon/arc-skill-eval/commit/d429dfec157f159fefc309529f25022d8aaf23d3))
* **evals:** M2B — grader (LLM-judge + script assertions) ([#17](https://github.com/andysolomon/arc-skill-eval/issues/17)) ([a3d1ce6](https://github.com/andysolomon/arc-skill-eval/commit/a3d1ce67678f4f5b1cac37d68ff1b4ac989b05ac))
* **evals:** M3a — arc-skill-eval run command wires discover → run → grade ([#18](https://github.com/andysolomon/arc-skill-eval/issues/18)) ([42db51a](https://github.com/andysolomon/arc-skill-eval/commit/42db51a951cde2ea71bfc8693a844d1567b22d0c))
* **eval:** surface terminal provider errors as case errors; document the dogfood run (W-000034) ([#116](https://github.com/andysolomon/arc-skill-eval/issues/116)) ([ffc3d7b](https://github.com/andysolomon/arc-skill-eval/commit/ffc3d7bf553a275ac49f3eb6c71ab032ed662ca2)), closes [#109](https://github.com/andysolomon/arc-skill-eval/issues/109)
* **eval:** wire --laminar into the run command ([#95](https://github.com/andysolomon/arc-skill-eval/issues/95)) ([10c2c34](https://github.com/andysolomon/arc-skill-eval/commit/10c2c343bd474858b1217f0d02ec0991d2c2fc30)), closes [#31](https://github.com/andysolomon/arc-skill-eval/issues/31) [#32](https://github.com/andysolomon/arc-skill-eval/issues/32)
* **fixtures:** materialize hermetic fixture workspaces ([88b7434](https://github.com/andysolomon/arc-skill-eval/commit/88b743484c667a581952ec7598e052f7545a233a))
* generate domain-aware negative cases ([7f0366b](https://github.com/andysolomon/arc-skill-eval/commit/7f0366bc28932fd81648dd3b8c1ccaa8489d8dd4)), closes [#47](https://github.com/andysolomon/arc-skill-eval/issues/47)
* guide create with arc-creating-evals skill ([9c729d0](https://github.com/andysolomon/arc-skill-eval/commit/9c729d05c0edcc1a62cada23b9c5dfa2810dab4f))
* infer deterministic eval assertions ([f1b6fba](https://github.com/andysolomon/arc-skill-eval/commit/f1b6fbaa6db7ed0a821a3ec25eeaf19d6d4305f8)), closes [#43](https://github.com/andysolomon/arc-skill-eval/issues/43)
* **load:** implement W-000003 skill discovery loaders ([5dd5e74](https://github.com/andysolomon/arc-skill-eval/commit/5dd5e74968062087219ec872aaa4dd73e0314246))
* **pi:** add SDK runner and session telemetry ([a12f93c](https://github.com/andysolomon/arc-skill-eval/commit/a12f93c99697feb001f953bfd649ee9998b7365c))
* **reporting:** implement JSON-first report artifacts ([0aafae9](https://github.com/andysolomon/arc-skill-eval/commit/0aafae986ae98b4a4569682b5e43a6fa5de99512))
* **runtime:** deterministic replay runtime proving the AgentRuntime seam (W-000045) ([#138](https://github.com/andysolomon/arc-skill-eval/issues/138)) ([188ca08](https://github.com/andysolomon/arc-skill-eval/commit/188ca087833f1c35f32a8fe9422a191fb0ab20d6)), closes [#136](https://github.com/andysolomon/arc-skill-eval/issues/136)
* **runtime:** extract an AgentRuntime interface with Pi SDK as the default (W-000044) ([#137](https://github.com/andysolomon/arc-skill-eval/issues/137)) ([50288a4](https://github.com/andysolomon/arc-skill-eval/commit/50288a4d043266a51543e666cbb7a551cb774617)), closes [#135](https://github.com/andysolomon/arc-skill-eval/issues/135)
* scaffold fixture inputs for generated evals ([89d9636](https://github.com/andysolomon/arc-skill-eval/commit/89d96363260ff5ab65f092a7c5e06cb70fa5fcb5)), closes [#46](https://github.com/andysolomon/arc-skill-eval/issues/46)
* scaffold starter eval suites ([4fadcde](https://github.com/andysolomon/arc-skill-eval/commit/4fadcde38376de298e95c257f3db18d33d9f4fc6)), closes [#42](https://github.com/andysolomon/arc-skill-eval/issues/42)
* **scorers:** implement deterministic scoring engine ([cb7e958](https://github.com/andysolomon/arc-skill-eval/commit/cb7e958b71ddd01e1c1e730a0e1e874c0d3a5f3b))
* **skills:** add arc-creating-evals authoring skill ([#19](https://github.com/andysolomon/arc-skill-eval/issues/19)) ([45f4e6b](https://github.com/andysolomon/arc-skill-eval/commit/45f4e6b511665079adaeeb611ad81646c22e5bd3)), closes [#13](https://github.com/andysolomon/arc-skill-eval/issues/13)
* suggest eval improvements from feedback ([6f922ce](https://github.com/andysolomon/arc-skill-eval/commit/6f922ce30c4d29b7834e79b19c963eaf6373d30e))
* summarize generated eval scaffolds ([374b3cb](https://github.com/andysolomon/arc-skill-eval/commit/374b3cbce186d86997bc63582e417f4c66b38f90)), closes [#45](https://github.com/andysolomon/arc-skill-eval/issues/45)
* support eval-owned pi agent dirs ([cdf43c5](https://github.com/andysolomon/arc-skill-eval/commit/cdf43c5c9048773270aaf249653aa2a227f0cc49)), closes [#39](https://github.com/andysolomon/arc-skill-eval/issues/39)
* surface --extra-skill distractor skills in the Skills panel ([#110](https://github.com/andysolomon/arc-skill-eval/issues/110)) ([a9558b9](https://github.com/andysolomon/arc-skill-eval/commit/a9558b9474fb90a3fdc4a7af60a29481a0d51d22)), closes [#104](https://github.com/andysolomon/arc-skill-eval/issues/104) [#105](https://github.com/andysolomon/arc-skill-eval/issues/105)
* **traces:** normalize Pi SDK runs into canonical traces ([9fb6240](https://github.com/andysolomon/arc-skill-eval/commit/9fb6240501173c4eb0cbd2e1758c7b66dd856506))
* **tui): ASCII-gate hint/help labels; docs(browse:** dedicated page + CLI ref ([#65](https://github.com/andysolomon/arc-skill-eval/issues/65)) ([0deccf1](https://github.com/andysolomon/arc-skill-eval/commit/0deccf1de6ad9eb553c81355d9fd825972578acd))
* **tui:** add run options form ([#92](https://github.com/andysolomon/arc-skill-eval/issues/92)) ([c66e806](https://github.com/andysolomon/arc-skill-eval/commit/c66e8066c76f4f2e6430b4efa9c687e55e23cc4c))
* **tui:** author typed assertions in the new-case form (W-000031) ([#113](https://github.com/andysolomon/arc-skill-eval/issues/113)) ([8d04446](https://github.com/andysolomon/arc-skill-eval/commit/8d04446a82ce54554965ce708c133d55c06e5f49)), closes [#106](https://github.com/andysolomon/arc-skill-eval/issues/106)
* **tui:** browse v7 — real artifact data, tabbed detail modes, filter/sort, feedback notes ([#67](https://github.com/andysolomon/arc-skill-eval/issues/67)) ([ed63a3a](https://github.com/andysolomon/arc-skill-eval/commit/ed63a3a7594e0e13e984d6abf89a03e82988080e))
* **tui:** browse v7-final — cross-iteration compare, R compare-rerun, themes, smoke test ([#68](https://github.com/andysolomon/arc-skill-eval/issues/68)) ([9198244](https://github.com/andysolomon/arc-skill-eval/commit/91982442132a81add95374f5989f78d52105bf84))
* **tui:** color/glyph fallback, --no-baseline, loader tests ([#64](https://github.com/andysolomon/arc-skill-eval/issues/64)) ([ef0270d](https://github.com/andysolomon/arc-skill-eval/commit/ef0270dea1296a04438681b5e77c5b2a0fc414a6))
* **tui:** guided eval-suite creation from browse (W-000032) ([#115](https://github.com/andysolomon/arc-skill-eval/issues/115)) ([c220af0](https://github.com/andysolomon/arc-skill-eval/commit/c220af0e58e4291dc890fee782d7b728dfab772f)), closes [#107](https://github.com/andysolomon/arc-skill-eval/issues/107)
* **tui:** model picker for guided create (W-000040) ([#133](https://github.com/andysolomon/arc-skill-eval/issues/133)) ([8259187](https://github.com/andysolomon/arc-skill-eval/commit/82591871ba5965d20a2c09483837b9ee98b65c23)), closes [#127](https://github.com/andysolomon/arc-skill-eval/issues/127)
* **tui:** offer a dry-run of a freshly authored case with evidence triage (W-000033) ([#114](https://github.com/andysolomon/arc-skill-eval/issues/114)) ([ce2a676](https://github.com/andysolomon/arc-skill-eval/commit/ce2a676b970390db4816690e6b78d7a8619ff25c)), closes [#108](https://github.com/andysolomon/arc-skill-eval/issues/108)
* **tui:** per-case accept/reject in guided-create review (W-000041) ([#134](https://github.com/andysolomon/arc-skill-eval/issues/134)) ([aaab166](https://github.com/andysolomon/arc-skill-eval/commit/aaab1663b65f76f0f08ca24aefb5de120ee3b650)), closes [#128](https://github.com/andysolomon/arc-skill-eval/issues/128)
* **tui:** render case errors distinctly in the run console (W-000042) ([#131](https://github.com/andysolomon/arc-skill-eval/issues/131)) ([a81a063](https://github.com/andysolomon/arc-skill-eval/commit/a81a0633b31dd45eb7cca28d008d336980b62ed0)), closes [#129](https://github.com/andysolomon/arc-skill-eval/issues/129)
* **tui:** v8 — in-process runs (no terminal handoff) + new-eval-case form ([#81](https://github.com/andysolomon/arc-skill-eval/issues/81)) ([277bf27](https://github.com/andysolomon/arc-skill-eval/commit/277bf27ec13319d2d452fde025ae9527af561441))
* write benchmark json for compare runs ([#25](https://github.com/andysolomon/arc-skill-eval/issues/25)) ([79196ef](https://github.com/andysolomon/arc-skill-eval/commit/79196ef42c2bcb3390afa9cd5e12c93e46d9b913))

### Bug Fixes

* **eval:** make Laminar spans actually reach the backend ([#100](https://github.com/andysolomon/arc-skill-eval/issues/100)) ([243c324](https://github.com/andysolomon/arc-skill-eval/commit/243c324d7e60a8f3d130f2f21db076795e75c0dd)), closes [#99](https://github.com/andysolomon/arc-skill-eval/issues/99) [#98](https://github.com/andysolomon/arc-skill-eval/issues/98)
* **eval:** stop judge assertions failing silently on an unusable default judge ([#103](https://github.com/andysolomon/arc-skill-eval/issues/103)) ([b0f0ee7](https://github.com/andysolomon/arc-skill-eval/commit/b0f0ee7de900986bae8d9491f54703b2396d4ec2))
* **eval:** wire real @lmnr-ai/lmnr span export ([#99](https://github.com/andysolomon/arc-skill-eval/issues/99)) ([2ec145e](https://github.com/andysolomon/arc-skill-eval/commit/2ec145ed04bfde4bd43068c7aac4af98a27e9a54)), closes [#98](https://github.com/andysolomon/arc-skill-eval/issues/98)
* honor pi default model settings ([11ff8d0](https://github.com/andysolomon/arc-skill-eval/commit/11ff8d0ef09f84d2e763719370c76e4a4c1111df))
* improve create dogfood heuristics ([e01c48c](https://github.com/andysolomon/arc-skill-eval/commit/e01c48c2bcce6d88c6ee4717b5e39fa13e0b256d)), closes [#44](https://github.com/andysolomon/arc-skill-eval/issues/44)
* make hello-world smoke eval deterministic (W-000020) ([eb7f1e9](https://github.com/andysolomon/arc-skill-eval/commit/eb7f1e9f1c4da22cf1420979ba4b15a65e7179e6)), closes [#49](https://github.com/andysolomon/arc-skill-eval/issues/49)
* **pi:** match current Pi CLI event shape in parity observations ([#12](https://github.com/andysolomon/arc-skill-eval/issues/12)) ([d0c66a3](https://github.com/andysolomon/arc-skill-eval/commit/d0c66a3075ac776b507a5493bd6d7320da8ac134))
* preflight eval-owned agent runtime ([59cee4f](https://github.com/andysolomon/arc-skill-eval/commit/59cee4f1399516a48a1e01a5ae62c9b14ca4b981)), closes [#48](https://github.com/andysolomon/arc-skill-eval/issues/48)
* reflow browse tui on terminal resize (W-000026) ([5005741](https://github.com/andysolomon/arc-skill-eval/commit/500574123ccb22db958883af01dd935b5d2f96be)), closes [#71](https://github.com/andysolomon/arc-skill-eval/issues/71)
* relax conventional commits trigger eval assertion (W-000026) ([6276f35](https://github.com/andysolomon/arc-skill-eval/commit/6276f35e4860368d976d4cdf41c7b9a83058b3fe)), closes [#77](https://github.com/andysolomon/arc-skill-eval/issues/77)
* **release:** use npm token for publish auth ([33c634a](https://github.com/andysolomon/arc-skill-eval/commit/33c634ad35edd4fccd723d6ef12296c70d73231c))
* support colon-tagged model ids ([582d184](https://github.com/andysolomon/arc-skill-eval/commit/582d1842ea7a6b3ed29f1ec64a5df7daa43fa318))
* **traces:** flag both-empty parity comparisons as explicit mismatch ([#11](https://github.com/andysolomon/arc-skill-eval/issues/11)) ([203711f](https://github.com/andysolomon/arc-skill-eval/commit/203711fa53d76830f5e339994766b84c1090531b))
* **tui:** run custom flags in process ([#86](https://github.com/andysolomon/arc-skill-eval/issues/86)) ([8cfb949](https://github.com/andysolomon/arc-skill-eval/commit/8cfb949350aaf2f9378032e8d677643c4413e145))
* **tui:** show eval suites before first run ([505d68e](https://github.com/andysolomon/arc-skill-eval/commit/505d68ed4ab338d1325723edb75b9cc57c386542))
* **tui:** wrap grading details to pane width ([#83](https://github.com/andysolomon/arc-skill-eval/issues/83)) ([f74701c](https://github.com/andysolomon/arc-skill-eval/commit/f74701cda6f3226ac62945583946351946e87cfb))
* wrap tui grading details (W-000024) ([c04adef](https://github.com/andysolomon/arc-skill-eval/commit/c04adefde78c096a9ccc9304a24bfb6fd18750c9)), closes [#76](https://github.com/andysolomon/arc-skill-eval/issues/76)

# Changelog

All notable changes to this project will be documented in this file.
