## [2.31.10](https://github.com/pchuri/confluence-cli/compare/v2.31.9...v2.31.10) (2027-01-02)


### Bug Fixes

* **converter:** escape pipes in table cells in html → markdown ([#312](https://github.com/pchuri/confluence-cli/issues/312)) ([5335333](https://github.com/pchuri/confluence-cli/commit/53353332ac5bab69f0e2117fe088a3bfc921208e)), closes [#x7c](https://github.com/pchuri/confluence-cli/issues/x7c)

## [2.31.9](https://github.com/pchuri/confluence-cli/compare/v2.31.8...v2.31.9) (2027-01-02)


### Bug Fixes

* don't let CONFLUENCE_READ_ONLY=1 or TRUE disable read-only mode ([#310](https://github.com/pchuri/confluence-cli/issues/310)) ([189cccb](https://github.com/pchuri/confluence-cli/commit/189cccbd019b142eeba26b303840dd2b2f6554f4))

## [2.31.8](https://github.com/pchuri/confluence-cli/compare/v2.31.7...v2.31.8) (2027-01-02)


### Bug Fixes

* **converter:** keep noformat and code bodies in markdown and text output ([#309](https://github.com/pchuri/confluence-cli/issues/309)) ([2494d06](https://github.com/pchuri/confluence-cli/commit/2494d064fba45672872da24e3196a0395743c0b2))

## [2.31.7](https://github.com/pchuri/confluence-cli/compare/v2.31.6...v2.31.7) (2026-12-23)


### Bug Fixes

* **deps:** share patched domutils across HTML conversions and packaged installs ([#308](https://github.com/pchuri/confluence-cli/issues/308)) ([602ee5f](https://github.com/pchuri/confluence-cli/commit/602ee5f660015961a1193f8e82a3061ec9526b57))

## [2.31.6](https://github.com/pchuri/confluence-cli/compare/v2.31.5...v2.31.6) (2026-12-13)


### Bug Fixes

* **converter:** caption image as block, keep inline extensions inline, escape panel label ([c7369ae](https://github.com/pchuri/confluence-cli/commit/c7369aebf67e38d8feb1fb92c2b93f8bd3cb8a18))
* **converter:** keep excerpt-include title through read, render Cloud panels once, keep image captions ([#306](https://github.com/pchuri/confluence-cli/issues/306)) ([effc958](https://github.com/pchuri/confluence-cli/commit/effc9580296edb8e913e44df80afe18639edb9fd))

## [2.31.5](https://github.com/pchuri/confluence-cli/compare/v2.31.4...v2.31.5) (2026-12-10)


### Bug Fixes

* **converter:** keep content of unhandled macros, Cloud mentions and emoticons in markdown output ([#305](https://github.com/pchuri/confluence-cli/issues/305)) ([1341215](https://github.com/pchuri/confluence-cli/commit/134121569f358f12a8bab959c03e2b03d8832665)), closes [#304](https://github.com/pchuri/confluence-cli/issues/304)

## [2.31.4](https://github.com/pchuri/confluence-cli/compare/v2.31.3...v2.31.4) (2026-11-30)


### Bug Fixes

* run cli correctly in compiled bun hosts ([#301](https://github.com/pchuri/confluence-cli/issues/301)) ([a56d78d](https://github.com/pchuri/confluence-cli/commit/a56d78d5beafca2fb3bdac984527683a78af497c))

## [2.31.3](https://github.com/pchuri/confluence-cli/compare/v2.31.2...v2.31.3) (2026-11-21)


### Bug Fixes

* **deps:** bump glob to 14.0.2 and minimatch to 11.0.1 via overrides ([1ea4a0c](https://github.com/pchuri/confluence-cli/commit/1ea4a0c87a4e839777f9186e9796f0c4f939d33b))

## [2.31.2](https://github.com/pchuri/confluence-cli/compare/v2.31.1...v2.31.2) (2026-11-16)


### Bug Fixes

* render emphasis next to CJK text (CJK-friendly amendment) ([#300](https://github.com/pchuri/confluence-cli/issues/300)) ([d7ca4cb](https://github.com/pchuri/confluence-cli/commit/d7ca4cba43480c213b9b09427a41bdc7408bb183))

## [2.31.1](https://github.com/pchuri/confluence-cli/compare/v2.31.0...v2.31.1) (2026-11-15)


### Bug Fixes

* use the v2 REST API for page and space operations on Confluence Cloud ([#298](https://github.com/pchuri/confluence-cli/issues/298)) ([470e0f2](https://github.com/pchuri/confluence-cli/commit/470e0f29bfef4887685ddfab49b4c752fdcfc03e))

# [2.31.0](https://github.com/pchuri/confluence-cli/compare/v2.30.6...v2.31.0) (2026-10-31)


### Features

* support Server/Data Center tiny links ([#284](https://github.com/pchuri/confluence-cli/issues/284)) ([7ffb799](https://github.com/pchuri/confluence-cli/commit/7ffb7995528779824e469d9ed741c1f9b34c8ed4))

## [2.30.6](https://github.com/pchuri/confluence-cli/compare/v2.30.5...v2.30.6) (2026-10-31)


### Bug Fixes

* **deps:** bump follow-redirects to 1.16.2 for GHSA-mrwp-f3q8-3g9p ([#294](https://github.com/pchuri/confluence-cli/issues/294)) ([6a63b93](https://github.com/pchuri/confluence-cli/commit/6a63b93803764b9c9003fb755c63e3e5f137f4fe))

## [2.30.5](https://github.com/pchuri/confluence-cli/compare/v2.30.4...v2.30.5) (2026-10-28)


### Bug Fixes

* only resolve tiny links on the configured origin ([#288](https://github.com/pchuri/confluence-cli/issues/288)) ([22e4780](https://github.com/pchuri/confluence-cli/commit/22e4780c9b27c32e34accbc1ff8d25dbfde609c7))

## [2.30.4](https://github.com/pchuri/confluence-cli/compare/v2.30.3...v2.30.4) (2026-10-21)


### Bug Fixes

* **deps:** bump follow-redirects to 1.16.1 ([df0ea25](https://github.com/pchuri/confluence-cli/commit/df0ea2524ab891443a8a1ce10bd6ef651f3a2ea3))

## [2.30.3](https://github.com/pchuri/confluence-cli/compare/v2.30.2...v2.30.3) (2026-10-17)


### Bug Fixes

* validate comment deletion and follow version pagination ([b34c20d](https://github.com/pchuri/confluence-cli/commit/b34c20d7d34cdcdc9912bec190abb81a8a8ae603))

## [2.30.2](https://github.com/pchuri/confluence-cli/compare/v2.30.1...v2.30.2) (2026-10-17)


### Bug Fixes

* **deps:** patch dev tooling CVE-2026-102277 ([#279](https://github.com/pchuri/confluence-cli/issues/279)) ([7da2270](https://github.com/pchuri/confluence-cli/commit/7da227083ea0a4227534c153c3d1ab3327bc9c70))

## [2.30.1](https://github.com/pchuri/confluence-cli/compare/v2.30.0...v2.30.1) (2026-10-17)


### Bug Fixes

* **deps:** patch transitive js-yaml CVE-2026-84375 ([#278](https://github.com/pchuri/confluence-cli/issues/278)) ([9945e44](https://github.com/pchuri/confluence-cli/commit/9945e4426f1d775e069a86a81d12781f86326b36))

# [2.30.0](https://github.com/pchuri/confluence-cli/compare/v2.29.1...v2.30.0) (2026-10-14)


### Features

* create inline comments on selected text via v2 API ([#277](https://github.com/pchuri/confluence-cli/issues/277)) ([e87e700](https://github.com/pchuri/confluence-cli/commit/e87e700b2b66f52a1e4f2f9a9848a93c4dd03311)), closes [#251](https://github.com/pchuri/confluence-cli/issues/251) [#251](https://github.com/pchuri/confluence-cli/issues/251)

## [2.29.1](https://github.com/pchuri/confluence-cli/compare/v2.29.0...v2.29.1) (2026-10-09)


### Bug Fixes

* paginate child pages for complete tree traversal ([#276](https://github.com/pchuri/confluence-cli/issues/276)) ([3a32376](https://github.com/pchuri/confluence-cli/commit/3a3237653ae78e31a196785076b845ae2d166c1d))

# [2.29.0](https://github.com/pchuri/confluence-cli/compare/v2.28.0...v2.29.0) (2026-10-07)


### Features

* **config:** support site URLs for scoped API link detection ([#275](https://github.com/pchuri/confluence-cli/issues/275)) ([68c10e0](https://github.com/pchuri/confluence-cli/commit/68c10e0d12c9240ee646b90b238a95a82dfa297b))

# [2.28.0](https://github.com/pchuri/confluence-cli/compare/v2.27.4...v2.28.0) (2026-10-05)


### Features

* map Markdown YAML front matter to content properties ([#273](https://github.com/pchuri/confluence-cli/issues/273)) ([2c3fe8d](https://github.com/pchuri/confluence-cli/commit/2c3fe8d86c0d62da802571f5754eb0ebe2426dde)), closes [#260](https://github.com/pchuri/confluence-cli/issues/260)

## [2.27.4](https://github.com/pchuri/confluence-cli/compare/v2.27.3...v2.27.4) (2026-10-04)


### Bug Fixes

* **client:** coordinate rate-limit backoff across concurrent requests ([#272](https://github.com/pchuri/confluence-cli/issues/272)) ([f22a087](https://github.com/pchuri/confluence-cli/commit/f22a087696e1e4080913ddab549d81701a681d15)), closes [#261](https://github.com/pchuri/confluence-cli/issues/261)

## [2.27.3](https://github.com/pchuri/confluence-cli/compare/v2.27.2...v2.27.3) (2026-10-04)


### Bug Fixes

* **converter:** keep <br> as a hard break in html → markdown lists and tables ([#271](https://github.com/pchuri/confluence-cli/issues/271)) ([d853acf](https://github.com/pchuri/confluence-cli/commit/d853acf83c8e99abe5d48358b4af952ef31b05c4)), closes [#248](https://github.com/pchuri/confluence-cli/issues/248) [#253](https://github.com/pchuri/confluence-cli/issues/253)

## [2.27.2](https://github.com/pchuri/confluence-cli/compare/v2.27.1...v2.27.2) (2026-10-04)


### Bug Fixes

* **converter:** honor <ol start> in html → markdown ([#270](https://github.com/pchuri/confluence-cli/issues/270)) ([ca153e3](https://github.com/pchuri/confluence-cli/commit/ca153e3e38fcd4abb0b095c1fdf1c7d6dd18881f)), closes [#246](https://github.com/pchuri/confluence-cli/issues/246) [#252](https://github.com/pchuri/confluence-cli/issues/252)

## [2.27.1](https://github.com/pchuri/confluence-cli/compare/v2.27.0...v2.27.1) (2026-10-04)


### Bug Fixes

* **converter:** escape literal fence-like prose so it cannot capture code blocks ([#269](https://github.com/pchuri/confluence-cli/issues/269)) ([4ad48ce](https://github.com/pchuri/confluence-cli/commit/4ad48cec37e4e07ed482317fbdae74705eb92e8b)), closes [#254](https://github.com/pchuri/confluence-cli/issues/254)

# [2.27.0](https://github.com/pchuri/confluence-cli/compare/v2.26.0...v2.27.0) (2026-10-04)


### Features

* **comments:** reply to inline threads and resolve/reopen via the v2 API ([#268](https://github.com/pchuri/confluence-cli/issues/268)) ([57033a8](https://github.com/pchuri/confluence-cli/commit/57033a8a0c29156e386f6cc36655343d1e9ea965)), closes [#251](https://github.com/pchuri/confluence-cli/issues/251)

# [2.26.0](https://github.com/pchuri/confluence-cli/compare/v2.25.11...v2.26.0) (2026-10-03)


### Features

* **converter:** add linkStyle auto for site-aware link rendering ([#267](https://github.com/pchuri/confluence-cli/issues/267)) ([5fcbabd](https://github.com/pchuri/confluence-cli/commit/5fcbabdbbe35b5bf0e586a031d0b23a9348470e4)), closes [#259](https://github.com/pchuri/confluence-cli/issues/259)

## [2.25.11](https://github.com/pchuri/confluence-cli/compare/v2.25.10...v2.25.11) (2026-10-03)


### Bug Fixes

* **converter:** emit **TOC** marker for toc macro in storage → markdown ([#266](https://github.com/pchuri/confluence-cli/issues/266)) ([5441f9b](https://github.com/pchuri/confluence-cli/commit/5441f9bdf5a75ba94c797fa1bea2f56849f4bb9b)), closes [#265](https://github.com/pchuri/confluence-cli/issues/265)

## [2.25.10](https://github.com/pchuri/confluence-cli/compare/v2.25.9...v2.25.10) (2026-10-01)


### Bug Fixes

* secure confluence-client.js (CWE-319) ([#256](https://github.com/pchuri/confluence-cli/issues/256)) ([a2d61c6](https://github.com/pchuri/confluence-cli/commit/a2d61c6299baffb13d876da306a19fee9346bbc4))

## [2.25.9](https://github.com/pchuri/confluence-cli/compare/v2.25.8...v2.25.9) (2026-10-01)


### Bug Fixes

* **attachments:** make --replace work on Data Center/Server ([#257](https://github.com/pchuri/confluence-cli/issues/257)) ([e9163e4](https://github.com/pchuri/confluence-cli/commit/e9163e40ff1f0bc94f3038e4b600a04cd7918099))
* **client:** back off when Retry-After is zero or not in the future ([#258](https://github.com/pchuri/confluence-cli/issues/258)) ([5d9b3b9](https://github.com/pchuri/confluence-cli/commit/5d9b3b91ac7a724c2ee2b3c0fef4071ced3c23a3))
* **deps:** update axios to 1.20.0 to unblock security audit ([#263](https://github.com/pchuri/confluence-cli/issues/263)) ([1f62546](https://github.com/pchuri/confluence-cli/commit/1f62546772c95c34d5654065064a7dbcd2742b1a))

## [2.25.8](https://github.com/pchuri/confluence-cli/compare/v2.25.7...v2.25.8) (2026-09-30)


### Bug Fixes

* **storage-walker:** keep <br/> inside list items as a hard line break ([#248](https://github.com/pchuri/confluence-cli/issues/248)) ([a087c64](https://github.com/pchuri/confluence-cli/commit/a087c6452afebd3a1f82b6c5008217e6b4bffbdf)), closes [#242](https://github.com/pchuri/confluence-cli/issues/242)

## [2.25.7](https://github.com/pchuri/confluence-cli/compare/v2.25.6...v2.25.7) (2026-09-30)


### Bug Fixes

* **storage-walker:** preserve nested task lists in storage → markdown ([#245](https://github.com/pchuri/confluence-cli/issues/245)) ([8698e72](https://github.com/pchuri/confluence-cli/commit/8698e726790f1405cec8098824c7667210310e35)), closes [#239](https://github.com/pchuri/confluence-cli/issues/239) [#240](https://github.com/pchuri/confluence-cli/issues/240)

## [2.25.6](https://github.com/pchuri/confluence-cli/compare/v2.25.5...v2.25.6) (2026-09-30)


### Bug Fixes

* **storage-walker:** honor <ol start> in storage → markdown ([#246](https://github.com/pchuri/confluence-cli/issues/246)) ([b115d36](https://github.com/pchuri/confluence-cli/commit/b115d36160feaac972fe654fc0134d3ef24111af)), closes [#241](https://github.com/pchuri/confluence-cli/issues/241)

## [2.25.5](https://github.com/pchuri/confluence-cli/compare/v2.25.4...v2.25.5) (2026-09-30)


### Bug Fixes

* **html-to-markdown:** preserve nested list structure in html → markdown ([#247](https://github.com/pchuri/confluence-cli/issues/247)) ([078886c](https://github.com/pchuri/confluence-cli/commit/078886c7c4b9dc5d1a04f43fd834b140ce852f48)), closes [#243](https://github.com/pchuri/confluence-cli/issues/243)

## [2.25.4](https://github.com/pchuri/confluence-cli/compare/v2.25.3...v2.25.4) (2026-09-30)


### Bug Fixes

* **deps:** bump markdown-it to ^14.3.2 to address GHSA-253c-mchw-3w2r ([#250](https://github.com/pchuri/confluence-cli/issues/250)) ([1df64d5](https://github.com/pchuri/confluence-cli/commit/1df64d5f9c2a7d4830b7869f723ebc2801c8949d)), closes [#249](https://github.com/pchuri/confluence-cli/issues/249)
* **storage-walker:** keep code blocks inside blockquotes and callouts byte-exact ([#249](https://github.com/pchuri/confluence-cli/issues/249)) ([dadfc93](https://github.com/pchuri/confluence-cli/commit/dadfc93eb96c5f78898f27d970ba2a19c1b3da7d)), closes [#244](https://github.com/pchuri/confluence-cli/issues/244)

## [2.25.3](https://github.com/pchuri/confluence-cli/compare/v2.25.2...v2.25.3) (2026-09-29)


### Bug Fixes

* **storage-walker:** preserve nested list structure in storage → markdown ([#239](https://github.com/pchuri/confluence-cli/issues/239)) ([cb429b1](https://github.com/pchuri/confluence-cli/commit/cb429b189b2edebd6f377b11002cc33a2bbffcea)), closes [#238](https://github.com/pchuri/confluence-cli/issues/238)

## [2.25.2](https://github.com/pchuri/confluence-cli/compare/v2.25.1...v2.25.2) (2026-09-22)


### Bug Fixes

* **plantuml:** share the format normalizer across CLI paths and cap inflate size ([#237](https://github.com/pchuri/confluence-cli/issues/237)) ([c594d52](https://github.com/pchuri/confluence-cli/commit/c594d522c7ccfff59fb577ed4ac1b3219352a9e2)), closes [#234](https://github.com/pchuri/confluence-cli/issues/234)

## [2.25.1](https://github.com/pchuri/confluence-cli/compare/v2.25.0...v2.25.1) (2026-09-22)


### Bug Fixes

* **pi:** forward CONFLUENCE_PLANTUML_FORMAT to CLI subprocess ([#236](https://github.com/pchuri/confluence-cli/issues/236)) ([8d39d37](https://github.com/pchuri/confluence-cli/commit/8d39d3774fa386dd406aa35f011b8f93ae0c7edc))

# [2.25.0](https://github.com/pchuri/confluence-cli/compare/v2.24.0...v2.25.0) (2026-09-22)


### Features

* **auth:** store API tokens in the macOS Keychain ([#235](https://github.com/pchuri/confluence-cli/issues/235)) ([eb395b2](https://github.com/pchuri/confluence-cli/commit/eb395b2516fff6b3eaac48db232cd6563242e682)), closes [#231](https://github.com/pchuri/confluence-cli/issues/231)

# [2.24.0](https://github.com/pchuri/confluence-cli/compare/v2.23.0...v2.24.0) (2026-09-21)


### Features

* **plantuml:** add plantumlcloud macro format option ([#232](https://github.com/pchuri/confluence-cli/issues/232)) ([338ef04](https://github.com/pchuri/confluence-cli/commit/338ef040f9642c23bacce47451f498267659ff15))

# [2.23.0](https://github.com/pchuri/confluence-cli/compare/v2.22.0...v2.23.0) (2026-09-07)


### Features

* **auth:** allow combining a session cookie with bearer/basic auth ([#230](https://github.com/pchuri/confluence-cli/issues/230)) ([a347bb8](https://github.com/pchuri/confluence-cli/commit/a347bb86dfdfc719cf2b23907a75df67385f492c))

# [2.22.0](https://github.com/pchuri/confluence-cli/compare/v2.21.0...v2.22.0) (2026-08-28)


### Features

* **export:** add attachment exclude patterns ([#229](https://github.com/pchuri/confluence-cli/issues/229)) ([b1bb913](https://github.com/pchuri/confluence-cli/commit/b1bb913ebb25159199ef7e5ee911c68017513ffc))

# [2.21.0](https://github.com/pchuri/confluence-cli/compare/v2.20.0...v2.21.0) (2026-08-27)


### Features

* add protected Pi Confluence tools ([#225](https://github.com/pchuri/confluence-cli/issues/225)) ([e328088](https://github.com/pchuri/confluence-cli/commit/e328088015a59a1e67092380250a3d5a8cb3902b))

# [2.20.0](https://github.com/pchuri/confluence-cli/compare/v2.19.1...v2.20.0) (2026-08-06)


### Features

* list folders with the children command ([#224](https://github.com/pchuri/confluence-cli/issues/224)) ([91a3b9d](https://github.com/pchuri/confluence-cli/commit/91a3b9d77cbb37dcbc250fd789b929ac4f0f9e6a))

## [2.19.1](https://github.com/pchuri/confluence-cli/compare/v2.19.0...v2.19.1) (2026-07-23)


### Bug Fixes

* escape passthrough tags in rendered attributes ([#222](https://github.com/pchuri/confluence-cli/issues/222)) ([71f1b31](https://github.com/pchuri/confluence-cli/commit/71f1b318b97dab815a6c41750291c1c44536f1dc))

# [2.19.0](https://github.com/pchuri/confluence-cli/compare/v2.18.1...v2.19.0) (2026-07-23)


### Features

* emit structured errors in JSON mode ([#221](https://github.com/pchuri/confluence-cli/issues/221)) ([45a0b87](https://github.com/pchuri/confluence-cli/commit/45a0b8745dc02e92f2feb64a760ca2b225f84f56))

## [2.18.1](https://github.com/pchuri/confluence-cli/compare/v2.18.0...v2.18.1) (2026-07-22)


### Bug Fixes

* bump axios to ^1.18.1 and linkify-it to 5.0.2 to resolve audit failures ([#220](https://github.com/pchuri/confluence-cli/issues/220)) ([778c639](https://github.com/pchuri/confluence-cli/commit/778c6394ca47888f1878be4af6651a7a7a4a43b7))

# [2.18.0](https://github.com/pchuri/confluence-cli/compare/v2.17.1...v2.18.0) (2026-07-19)


### Features

* retry rate-limited requests and share pagination logic ([#218](https://github.com/pchuri/confluence-cli/issues/218)) ([281b9a6](https://github.com/pchuri/confluence-cli/commit/281b9a68cca4d8c8257703fe3230ff7b06676d8f))

## [2.17.1](https://github.com/pchuri/confluence-cli/compare/v2.17.0...v2.17.1) (2026-07-17)


### Bug Fixes

* match Cloud domains case-insensitively when inferring API path ([1c0455f](https://github.com/pchuri/confluence-cli/commit/1c0455f9309990f2f33455ff43c93c4e3e74711d))

# [2.17.0](https://github.com/pchuri/confluence-cli/compare/v2.16.2...v2.17.0) (2026-07-17)


### Features

* add NETRC support ([#216](https://github.com/pchuri/confluence-cli/issues/216)) ([79d1757](https://github.com/pchuri/confluence-cli/commit/79d17578f128eb21db6beac92e8c07a8849e0300))

## [2.16.2](https://github.com/pchuri/confluence-cli/compare/v2.16.1...v2.16.2) (2026-07-15)


### Bug Fixes

* preserve same-space page links in Markdown ([#217](https://github.com/pchuri/confluence-cli/issues/217)) ([d59a25a](https://github.com/pchuri/confluence-cli/commit/d59a25af79d1ad4f07b8def380513c1d6f87da8e)), closes [#215](https://github.com/pchuri/confluence-cli/issues/215)

## [2.16.1](https://github.com/pchuri/confluence-cli/compare/v2.16.0...v2.16.1) (2026-07-10)


### Bug Fixes

* render external links as standard anchors ([#214](https://github.com/pchuri/confluence-cli/issues/214)) ([2fa54fb](https://github.com/pchuri/confluence-cli/commit/2fa54fb396bc5a7e7b46792af4cc296856447d4a))

# [2.16.0](https://github.com/pchuri/confluence-cli/compare/v2.15.1...v2.16.0) (2026-07-09)


### Features

* support Confluence macro placeholders ([b7deb0d](https://github.com/pchuri/confluence-cli/commit/b7deb0dd667d842140fe4297c8eee914c7c6cfbb)), closes [#210](https://github.com/pchuri/confluence-cli/issues/210) [#211](https://github.com/pchuri/confluence-cli/issues/211)

## [2.15.1](https://github.com/pchuri/confluence-cli/compare/v2.15.0...v2.15.1) (2026-07-06)


### Bug Fixes

* **convert:** pass through <br> in markdown so table cells can have line breaks ([#209](https://github.com/pchuri/confluence-cli/issues/209)) ([ae811e4](https://github.com/pchuri/confluence-cli/commit/ae811e4b7d64a3ed294632b1f0a5699b2dc52a60))

# [2.15.0](https://github.com/pchuri/confluence-cli/compare/v2.14.1...v2.15.0) (2026-06-26)


### Features

* support XDG Base Directory Specification for config location ([#208](https://github.com/pchuri/confluence-cli/issues/208)) ([b8d63fd](https://github.com/pchuri/confluence-cli/commit/b8d63fdadee472c80aa7e2f4314770c6242424c7))

## [2.14.1](https://github.com/pchuri/confluence-cli/compare/v2.14.0...v2.14.1) (2026-06-24)


### Bug Fixes

* **api:** prevent cross-origin credential leakage ([#207](https://github.com/pchuri/confluence-cli/issues/207)) ([1d614b2](https://github.com/pchuri/confluence-cli/commit/1d614b2900871cf2ecb646a761c16a689284f8d2))
* clarify bodyless Confluence content errors ([#206](https://github.com/pchuri/confluence-cli/issues/206)) ([62fee88](https://github.com/pchuri/confluence-cli/commit/62fee88ef0eba2ef09a84545f0d63f433cafad3d))

# [2.14.0](https://github.com/pchuri/confluence-cli/compare/v2.13.0...v2.14.0) (2026-06-21)


### Features

* add --json output to mutation commands ([#205](https://github.com/pchuri/confluence-cli/issues/205)) ([bccdbd3](https://github.com/pchuri/confluence-cli/commit/bccdbd3b2f995be9bb9ab847dfefae725d953794)), closes [#203](https://github.com/pchuri/confluence-cli/issues/203)

# [2.13.0](https://github.com/pchuri/confluence-cli/compare/v2.12.0...v2.13.0) (2026-06-20)


### Features

* add global --json flag and deprecate per-command --format json ([#204](https://github.com/pchuri/confluence-cli/issues/204)) ([ee523ee](https://github.com/pchuri/confluence-cli/commit/ee523eeaa5c1acb0ebb309bcf890dfba320aff36)), closes [#203](https://github.com/pchuri/confluence-cli/issues/203)

# [2.12.0](https://github.com/pchuri/confluence-cli/compare/v2.11.2...v2.12.0) (2026-06-12)


### Features

* add --format auto option for write commands ([#200](https://github.com/pchuri/confluence-cli/issues/200)) ([89059c6](https://github.com/pchuri/confluence-cli/commit/89059c6187c089813f002cb9b0513822c4d363a1))

## [2.11.2](https://github.com/pchuri/confluence-cli/compare/v2.11.1...v2.11.2) (2026-06-05)


### Bug Fixes

* **attachments:** use REST download endpoint on Cloud to fix 401 ([#199](https://github.com/pchuri/confluence-cli/issues/199)) ([ceea6e8](https://github.com/pchuri/confluence-cli/commit/ceea6e876f99f66f7e822da052491d741095b12c)), closes [#198](https://github.com/pchuri/confluence-cli/issues/198) [#80](https://github.com/pchuri/confluence-cli/issues/80)

## [2.11.1](https://github.com/pchuri/confluence-cli/compare/v2.11.0...v2.11.1) (2026-06-01)


### Bug Fixes

* **config:** prevent init crash when existing config lacks a profiles key ([#197](https://github.com/pchuri/confluence-cli/issues/197)) ([cd235d7](https://github.com/pchuri/confluence-cli/commit/cd235d741dd3fa6c20f6b1345421e9c2f1ffe0e3))

# [2.11.0](https://github.com/pchuri/confluence-cli/compare/v2.10.0...v2.11.0) (2026-05-30)


### Bug Fixes

* **deps:** bump axios to ~1.16.1 to address high-severity advisories ([#194](https://github.com/pchuri/confluence-cli/issues/194)) ([2be46b2](https://github.com/pchuri/confluence-cli/commit/2be46b256061c8d4069c7d7117d51ddc8da488ac))


### Features

* convert markdown plantuml fences to confluence plantuml macro ([#193](https://github.com/pchuri/confluence-cli/issues/193)) ([c88f9dd](https://github.com/pchuri/confluence-cli/commit/c88f9ddffb1edcedc6cd8be2c86e6a6758d4920c))

# [2.10.0](https://github.com/pchuri/confluence-cli/compare/v2.9.0...v2.10.0) (2026-05-29)


### Features

* add plantuml macro support to markdown conversion ([#192](https://github.com/pchuri/confluence-cli/issues/192)) ([f1538db](https://github.com/pchuri/confluence-cli/commit/f1538dbd7c1e4023d5752ae02c6c7291c34322c1))

# [2.9.0](https://github.com/pchuri/confluence-cli/compare/v2.8.0...v2.9.0) (2026-05-28)


### Features

* add `api` command for arbitrary authenticated requests ([#189](https://github.com/pchuri/confluence-cli/issues/189)) ([4852b77](https://github.com/pchuri/confluence-cli/commit/4852b77c31d87cfd1e7c5ff836bbcfadb007d27c)), closes [#186](https://github.com/pchuri/confluence-cli/issues/186) [#184](https://github.com/pchuri/confluence-cli/issues/184)

# [2.8.0](https://github.com/pchuri/confluence-cli/compare/v2.7.0...v2.8.0) (2026-05-23)


### Features

* **auth:** add 'none' auth type for reverse-proxy injected credentials ([#190](https://github.com/pchuri/confluence-cli/issues/190)) ([21a03bd](https://github.com/pchuri/confluence-cli/commit/21a03bd9fd11dc000c793f22254c2414e7939f22))

# [2.7.0](https://github.com/pchuri/confluence-cli/compare/v2.6.3...v2.7.0) (2026-05-18)


### Features

* **search:** add start offset pagination ([#188](https://github.com/pchuri/confluence-cli/issues/188)) ([f8c73bd](https://github.com/pchuri/confluence-cli/commit/f8c73bd24cc93cc0c9fa1327f9474f445ea89875))

## [2.6.3](https://github.com/pchuri/confluence-cli/compare/v2.6.2...v2.6.3) (2026-05-12)


### Bug Fixes

* **convert:** read stdin as a stream and guard against TTY-only invocations ([#184](https://github.com/pchuri/confluence-cli/issues/184)) ([fda2860](https://github.com/pchuri/confluence-cli/commit/fda2860517870ec7245364809a4520c4d94d0113))

## [2.6.2](https://github.com/pchuri/confluence-cli/compare/v2.6.1...v2.6.2) (2026-05-12)


### Bug Fixes

* **client:** route createPage/createChildPage html through htmlToConfluenceStorage ([#183](https://github.com/pchuri/confluence-cli/issues/183)) ([6946cd7](https://github.com/pchuri/confluence-cli/commit/6946cd76e8c90b51b23cd3459284fab5d9317624))

## [2.6.1](https://github.com/pchuri/confluence-cli/compare/v2.6.0...v2.6.1) (2026-05-10)


### Bug Fixes

* **convert:** route html → markdown through htmlToMarkdown ([#180](https://github.com/pchuri/confluence-cli/issues/180)) ([384d631](https://github.com/pchuri/confluence-cli/commit/384d63141fecdfa8a6d6b642f1928716b5c71a5d))

# [2.6.0](https://github.com/pchuri/confluence-cli/compare/v2.5.0...v2.6.0) (2026-05-07)


### Features

* **converter:** add details/summary and HTML block support to markdown conversion ([#177](https://github.com/pchuri/confluence-cli/issues/177)) ([a4cc7a0](https://github.com/pchuri/confluence-cli/commit/a4cc7a04746f9a56798babf7d16e59eb40ed439c))

# [2.5.0](https://github.com/pchuri/confluence-cli/compare/v2.4.0...v2.5.0) (2026-05-06)


### Bug Fixes

* **deps:** bump axios to ~1.15.2 to address security advisories ([#174](https://github.com/pchuri/confluence-cli/issues/174)) ([0a1492b](https://github.com/pchuri/confluence-cli/commit/0a1492ba0ffea887c9d392cd8f0a68c57144348e)), closes [GHSA-w9j2-pv#6h63](https://github.com/GHSA-w9j2-pv/issues/6h63) [#173](https://github.com/pchuri/confluence-cli/issues/173)
* **walker:** preserve attributes on <ul>/<ol>/<li> in markdown→storage ([#170](https://github.com/pchuri/confluence-cli/issues/170)) ([b5c172a](https://github.com/pchuri/confluence-cli/commit/b5c172a79508203cfa45eda335e1c4fa8f4a3ef6)), closes [#153](https://github.com/pchuri/confluence-cli/issues/153)


### Features

* add page version listing and purge commands ([#171](https://github.com/pchuri/confluence-cli/issues/171)) ([2bd5c37](https://github.com/pchuri/confluence-cli/commit/2bd5c3735c1e14ca9b16dd32f53042df9e459ad9))

# [2.4.0](https://github.com/pchuri/confluence-cli/compare/v2.3.1...v2.4.0) (2026-05-04)


### Features

* **spaces:** paginate getSpaces and add --all flag ([#169](https://github.com/pchuri/confluence-cli/issues/169)) ([f967861](https://github.com/pchuri/confluence-cli/commit/f96786137e172f4d7e5140ce54d8df79190adc3b)), closes [#168](https://github.com/pchuri/confluence-cli/issues/168)

## [2.3.1](https://github.com/pchuri/confluence-cli/compare/v2.3.0...v2.3.1) (2026-05-04)


### Bug Fixes

* **walker:** preserve <u>/<sub>/<sup>/<mark> on storage ↔ markdown round-trip ([#167](https://github.com/pchuri/confluence-cli/issues/167)) ([a6857db](https://github.com/pchuri/confluence-cli/commit/a6857db27378e0754f88e6e8215592f56e862030)), closes [#155](https://github.com/pchuri/confluence-cli/issues/155) [#2](https://github.com/pchuri/confluence-cli/issues/2)

# [2.3.0](https://github.com/pchuri/confluence-cli/compare/v2.2.0...v2.3.0) (2026-05-03)


### Features

* add --type flag for folder support ([#165](https://github.com/pchuri/confluence-cli/issues/165)) ([d2958c8](https://github.com/pchuri/confluence-cli/commit/d2958c80c872b13f3009611379bf7e6053c733bc)), closes [#164](https://github.com/pchuri/confluence-cli/issues/164)

# [2.2.0](https://github.com/pchuri/confluence-cli/compare/v2.1.12...v2.2.0) (2026-05-03)


### Features

* **client:** add limit configurable in getSpaces and spaces command ([#166](https://github.com/pchuri/confluence-cli/issues/166)) ([c4d3830](https://github.com/pchuri/confluence-cli/commit/c4d383013df9f4445a0fb512101b9b1829e35368))

## [2.1.12](https://github.com/pchuri/confluence-cli/compare/v2.1.11...v2.1.12) (2026-05-03)


### Bug Fixes

* **walker:** surface parser warnings for malformed storage XML ([#144](https://github.com/pchuri/confluence-cli/issues/144)) ([#162](https://github.com/pchuri/confluence-cli/issues/162)) ([995cdaa](https://github.com/pchuri/confluence-cli/commit/995cdaafee1869dcbca1a855b1713a1f31e54f33))

## [2.1.11](https://github.com/pchuri/confluence-cli/compare/v2.1.10...v2.1.11) (2026-05-01)


### Bug Fixes

* **walker:** drop malformed markers for empty expand title and shared-block key ([#158](https://github.com/pchuri/confluence-cli/issues/158)) ([#161](https://github.com/pchuri/confluence-cli/issues/161)) ([3a49a57](https://github.com/pchuri/confluence-cli/commit/3a49a57976bfb527ca6149d4ef55548393c56636))

## [2.1.10](https://github.com/pchuri/confluence-cli/compare/v2.1.9...v2.1.10) (2026-05-01)


### Bug Fixes

* **walker:** drop malformed marker text for empty/missing macro params ([#140](https://github.com/pchuri/confluence-cli/issues/140)) ([#157](https://github.com/pchuri/confluence-cli/issues/157)) ([ecde713](https://github.com/pchuri/confluence-cli/commit/ecde713ef2d78fddfc31291f7a089c4760ff49c7))

## [2.1.9](https://github.com/pchuri/confluence-cli/compare/v2.1.8...v2.1.9) (2026-05-01)


### Bug Fixes

* **walker:** escape markdown special chars in ri:content-title ([#143](https://github.com/pchuri/confluence-cli/issues/143)) ([#156](https://github.com/pchuri/confluence-cli/issues/156)) ([3e3c53e](https://github.com/pchuri/confluence-cli/commit/3e3c53e53a783091055174625ac980bf3b45ce4a))

## [2.1.8](https://github.com/pchuri/confluence-cli/compare/v2.1.7...v2.1.8) (2026-04-30)


### Bug Fixes

* **walker:** preserve <s>/<del> strikethrough on storage → markdown ([#154](https://github.com/pchuri/confluence-cli/issues/154)) ([788efaf](https://github.com/pchuri/confluence-cli/commit/788efafee678c1fe4758c7ef361feccdf53db3a7)), closes [#141](https://github.com/pchuri/confluence-cli/issues/141) [#141](https://github.com/pchuri/confluence-cli/issues/141)

## [2.1.7](https://github.com/pchuri/confluence-cli/compare/v2.1.6...v2.1.7) (2026-04-30)


### Bug Fixes

* **walker:** handle external <ri:url> images in handleImage ([#152](https://github.com/pchuri/confluence-cli/issues/152)) ([97e290b](https://github.com/pchuri/confluence-cli/commit/97e290bc3701f736f71044cd6074ae232f64249e)), closes [#142](https://github.com/pchuri/confluence-cli/issues/142)

## [2.1.6](https://github.com/pchuri/confluence-cli/compare/v2.1.5...v2.1.6) (2026-04-29)


### Bug Fixes

* **html-to-markdown:** stop language token at whitespace in fence info ([#150](https://github.com/pchuri/confluence-cli/issues/150)) ([17a31e2](https://github.com/pchuri/confluence-cli/commit/17a31e2719e6426d0961903f2a55625d0091e4db)), closes [#148](https://github.com/pchuri/confluence-cli/issues/148)

## [2.1.5](https://github.com/pchuri/confluence-cli/compare/v2.1.4...v2.1.5) (2026-04-29)


### Bug Fixes

* **html-to-markdown:** preserve indentation inside fenced code blocks ([#147](https://github.com/pchuri/confluence-cli/issues/147)) ([044e46b](https://github.com/pchuri/confluence-cli/commit/044e46b10b63d323634095e71edf81edbcecf177)), closes [#139](https://github.com/pchuri/confluence-cli/issues/139) [#146](https://github.com/pchuri/confluence-cli/issues/146) [#145](https://github.com/pchuri/confluence-cli/issues/145) [#149](https://github.com/pchuri/confluence-cli/issues/149) [#96](https://github.com/pchuri/confluence-cli/issues/96) [#x60](https://github.com/pchuri/confluence-cli/issues/x60) [#96](https://github.com/pchuri/confluence-cli/issues/96) [#96](https://github.com/pchuri/confluence-cli/issues/96) [#96](https://github.com/pchuri/confluence-cli/issues/96)

## [2.1.4](https://github.com/pchuri/confluence-cli/compare/v2.1.3...v2.1.4) (2026-04-29)


### Bug Fixes

* **walker:** preserve indentation inside fenced code blocks ([#145](https://github.com/pchuri/confluence-cli/issues/145)) ([709aaee](https://github.com/pchuri/confluence-cli/commit/709aaee9266d34960b748db11700975ffdbfac62)), closes [#139](https://github.com/pchuri/confluence-cli/issues/139)

## [2.1.3](https://github.com/pchuri/confluence-cli/compare/v2.1.2...v2.1.3) (2026-04-29)


### Bug Fixes

* **converter:** emit `> **MARKER**` form to close admonition round-trip ([#136](https://github.com/pchuri/confluence-cli/issues/136)) ([d5a2d9f](https://github.com/pchuri/confluence-cli/commit/d5a2d9f29d4aecf621e3fb1bb394b294d94a02f2)), closes [#135](https://github.com/pchuri/confluence-cli/issues/135)

## [2.1.2](https://github.com/pchuri/confluence-cli/compare/v2.1.1...v2.1.2) (2026-04-28)


### Bug Fixes

* scope `[!info]` admonition rewrite to block context ([#134](https://github.com/pchuri/confluence-cli/issues/134)) ([ab28d23](https://github.com/pchuri/confluence-cli/commit/ab28d231161b23c929254d578bba84d5470ef7a4))

## [2.1.1](https://github.com/pchuri/confluence-cli/compare/v2.1.0...v2.1.1) (2026-04-28)


### Bug Fixes

* strip callout markers and narrow detection to paragraph start ([#132](https://github.com/pchuri/confluence-cli/issues/132)) ([8bec8b3](https://github.com/pchuri/confluence-cli/commit/8bec8b36c98a9ef1929760aef313471f05bf10d4))

# [2.1.0](https://github.com/pchuri/confluence-cli/compare/v2.0.2...v2.1.0) (2026-04-28)


### Features

* **converter:** add EXPAND marker for collapsible expand macro ([#130](https://github.com/pchuri/confluence-cli/issues/130)) ([efe0677](https://github.com/pchuri/confluence-cli/commit/efe067736e0abec034e08b4052f0375e4e066a94))

## [2.0.2](https://github.com/pchuri/confluence-cli/compare/v2.0.1...v2.0.2) (2026-04-27)


### Bug Fixes

* **client:** isolate per-userkey failures in resolveUserKeysInHtml ([#129](https://github.com/pchuri/confluence-cli/issues/129)) ([4185b4a](https://github.com/pchuri/confluence-cli/commit/4185b4a46313ea681a85e25c694ff2ce1fa3fa5f))

## [2.0.1](https://github.com/pchuri/confluence-cli/compare/v2.0.0...v2.0.1) (2026-04-27)


### Bug Fixes

* **config:** type-guard remaining CLI option validation against non-strings ([#128](https://github.com/pchuri/confluence-cli/issues/128)) ([c7c1a31](https://github.com/pchuri/confluence-cli/commit/c7c1a312820f25b62ac530bfad1d8f4156214534)), closes [#124](https://github.com/pchuri/confluence-cli/issues/124)

# [2.0.0](https://github.com/pchuri/confluence-cli/compare/v1.35.0...v2.0.0) (2026-04-27)


* feat!: change blockquote default from info macro to plain <blockquote> (#127) ([c162d68](https://github.com/pchuri/confluence-cli/commit/c162d68c4660ce2fddf7effd9b9ce5efdb7358f1)), closes [#127](https://github.com/pchuri/confluence-cli/issues/127) [#125](https://github.com/pchuri/confluence-cli/issues/125)


### BREAKING CHANGES

* Unmarked markdown blockquotes are no longer auto-wrapped in a Confluence info macro. To preserve the old behavior, prefix the blockquote with `> **INFO**`. Existing pages already containing info macros are unaffected — `storageToMarkdown` still emits `[!info]` for them, which `markdownToStorage` re-expands.

# [1.35.0](https://github.com/pchuri/confluence-cli/compare/v1.34.0...v1.35.0) (2026-04-27)


### Features

* **converter:** round-trip anchor macros and same-page anchor links ([#126](https://github.com/pchuri/confluence-cli/issues/126)) ([3dfb276](https://github.com/pchuri/confluence-cli/commit/3dfb2765911c88630a0c73a63719fc52e1111db6)), closes [#118](https://github.com/pchuri/confluence-cli/issues/118)

# [1.34.0](https://github.com/pchuri/confluence-cli/compare/v1.33.3...v1.34.0) (2026-04-27)


### Features

* add TOC, ANCHOR, and same-page anchor link conversions ([#118](https://github.com/pchuri/confluence-cli/issues/118)) ([213b910](https://github.com/pchuri/confluence-cli/commit/213b9102dcdf470a94ce8ee32616e37017f4c3b0)), closes [#125](https://github.com/pchuri/confluence-cli/issues/125)

## [1.33.3](https://github.com/pchuri/confluence-cli/compare/v1.33.2...v1.33.3) (2026-04-27)


### Bug Fixes

* preserve href on <a> tags during markdown conversion ([#123](https://github.com/pchuri/confluence-cli/issues/123)) ([1b2036d](https://github.com/pchuri/confluence-cli/commit/1b2036d8d8b418ba90e5fbb1ead1bbfdeabd0ff8)), closes [#122](https://github.com/pchuri/confluence-cli/issues/122)

## [1.33.2](https://github.com/pchuri/confluence-cli/compare/v1.33.1...v1.33.2) (2026-04-27)


### Bug Fixes

* **config:** harden CLI option and config-file parsing against bad input ([#124](https://github.com/pchuri/confluence-cli/issues/124)) ([1ee18ef](https://github.com/pchuri/confluence-cli/commit/1ee18ef33c3550a40155bec68f396959d857b52c))

## [1.33.1](https://github.com/pchuri/confluence-cli/compare/v1.33.0...v1.33.1) (2026-04-26)


### Bug Fixes

* **security:** refuse cross-host attachment downloads ([#121](https://github.com/pchuri/confluence-cli/issues/121)) ([64b87c4](https://github.com/pchuri/confluence-cli/commit/64b87c4160b86c164b47862582fd47ce67d1f342))

# [1.33.0](https://github.com/pchuri/confluence-cli/compare/v1.32.1...v1.33.0) (2026-04-24)


### Features

* add configurable linkStyle for storage-format link output ([#117](https://github.com/pchuri/confluence-cli/issues/117)) ([18aa60c](https://github.com/pchuri/confluence-cli/commit/18aa60c19dcce02028257902d07a50613860d5df))

## [1.32.1](https://github.com/pchuri/confluence-cli/compare/v1.32.0...v1.32.1) (2026-04-24)


### Bug Fixes

* publish prod-only npm-shrinkwrap to avoid devDependency leakage ([#116](https://github.com/pchuri/confluence-cli/issues/116)) ([d2a7241](https://github.com/pchuri/confluence-cli/commit/d2a72419c1de92f8059521de29f576de2e58b72f)), closes [#110](https://github.com/pchuri/confluence-cli/issues/110)

# [1.32.0](https://github.com/pchuri/confluence-cli/compare/v1.31.1...v1.32.0) (2026-04-24)


### Features

* add json metadata and storage read support ([#115](https://github.com/pchuri/confluence-cli/issues/115)) ([179fe4f](https://github.com/pchuri/confluence-cli/commit/179fe4fed4c77bf89589855d69abe8353a0dffe2))

## [1.31.1](https://github.com/pchuri/confluence-cli/compare/v1.31.0...v1.31.1) (2026-04-22)


### Performance Improvements

* parallelize getAllDescendantPages sibling fetches ([#113](https://github.com/pchuri/confluence-cli/issues/113)) ([bdee5de](https://github.com/pchuri/confluence-cli/commit/bdee5deb4b28300ec644cafad99f6935d2dfc459))

# [1.31.0](https://github.com/pchuri/confluence-cli/compare/v1.30.2...v1.31.0) (2026-04-22)


### Features

* add cookie authentication for Enterprise SSO ([#111](https://github.com/pchuri/confluence-cli/issues/111)) ([9fe55f3](https://github.com/pchuri/confluence-cli/commit/9fe55f38e4fdad97905cb824062f1af4723c45a5)), closes [#106](https://github.com/pchuri/confluence-cli/issues/106)

## [1.30.2](https://github.com/pchuri/confluence-cli/compare/v1.30.1...v1.30.2) (2026-04-19)


### Bug Fixes

* escape regex metacharacters in userkey before replacement ([#109](https://github.com/pchuri/confluence-cli/issues/109)) ([394b72c](https://github.com/pchuri/confluence-cli/commit/394b72cf99a11614e394a3bedff52011f563843d))

## [1.30.1](https://github.com/pchuri/confluence-cli/compare/v1.30.0...v1.30.1) (2026-04-15)


### Bug Fixes

* preserve internal page links with custom display text in markdown conversion ([#105](https://github.com/pchuri/confluence-cli/issues/105)) ([06382f3](https://github.com/pchuri/confluence-cli/commit/06382f3317c84c252adb03e0b956c3ca1a5fb66a)), closes [#104](https://github.com/pchuri/confluence-cli/issues/104)

# [1.30.0](https://github.com/pchuri/confluence-cli/compare/v1.29.1...v1.30.0) (2026-04-13)


### Features

* support Confluence tiny links (/wiki/x/<code>) as pageId input ([#101](https://github.com/pchuri/confluence-cli/issues/101)) ([dcccc8e](https://github.com/pchuri/confluence-cli/commit/dcccc8e2420cda0e6b333be430845e1e68e7afaf)), closes [#100](https://github.com/pchuri/confluence-cli/issues/100)

## [1.29.1](https://github.com/pchuri/confluence-cli/compare/v1.29.0...v1.29.1) (2026-04-11)


### Bug Fixes

* upgrade axios to ^1.15.0 to address security vulnerabilities ([#97](https://github.com/pchuri/confluence-cli/issues/97)) ([98344f4](https://github.com/pchuri/confluence-cli/commit/98344f4131ec3777c161c0aad516c59fb976daff)), closes [#96](https://github.com/pchuri/confluence-cli/issues/96)

# [1.29.0](https://github.com/pchuri/confluence-cli/compare/v1.28.0...v1.29.0) (2026-04-09)


### Features

* add Claude Code marketplace plugin ([#95](https://github.com/pchuri/confluence-cli/issues/95)) ([026794e](https://github.com/pchuri/confluence-cli/commit/026794e351eee93e988b63c626864c17c88876a0))

# [1.28.0](https://github.com/pchuri/confluence-cli/compare/v1.27.8...v1.28.0) (2026-04-04)


### Features

* add local format conversion command ([#92](https://github.com/pchuri/confluence-cli/issues/92)) ([5425e4e](https://github.com/pchuri/confluence-cli/commit/5425e4e53c33e57365dbefd02f404affa53b9e42)), closes [#91](https://github.com/pchuri/confluence-cli/issues/91)

## [1.27.8](https://github.com/pchuri/confluence-cli/compare/v1.27.7...v1.27.8) (2026-04-02)


### Bug Fixes

* include npm-shrinkwrap.json in published package ([#90](https://github.com/pchuri/confluence-cli/issues/90)) ([58ad062](https://github.com/pchuri/confluence-cli/commit/58ad062d3fdac346fd4312faee46ae3ada8cbb92)), closes [#89](https://github.com/pchuri/confluence-cli/issues/89)

## [1.27.7](https://github.com/pchuri/confluence-cli/compare/v1.27.6...v1.27.7) (2026-04-01)


### Bug Fixes

* publish npm-shrinkwrap.json to pin transitive dependencies ([#88](https://github.com/pchuri/confluence-cli/issues/88)) ([d0dffd2](https://github.com/pchuri/confluence-cli/commit/d0dffd2fa0f9def2cb3a4f6a8a711d14daf3c916)), closes [#86](https://github.com/pchuri/confluence-cli/issues/86)

## [1.27.6](https://github.com/pchuri/confluence-cli/compare/v1.27.5...v1.27.6) (2026-03-26)


### Bug Fixes

* **docs:** correct search examples in SKILL.md to use --cql flag ([#84](https://github.com/pchuri/confluence-cli/issues/84)) ([86800b5](https://github.com/pchuri/confluence-cli/commit/86800b5fc064112f881299417d72b2df02b051ae))

## [1.27.5](https://github.com/pchuri/confluence-cli/compare/v1.27.4...v1.27.5) (2026-03-23)


### Bug Fixes

* make wiki path prefix configurable based on apiPath ([#83](https://github.com/pchuri/confluence-cli/issues/83)) ([fb58a37](https://github.com/pchuri/confluence-cli/commit/fb58a37ebb3ec82fe9237017431c5f5fb59f824a)), closes [/github.com/pchuri/confluence-cli/pull/83#issuecomment-4108336611](https://github.com//github.com/pchuri/confluence-cli/pull/83/issues/issuecomment-4108336611)

## [1.27.4](https://github.com/pchuri/confluence-cli/compare/v1.27.3...v1.27.4) (2026-03-19)


### Bug Fixes

* preserve line breaks when converting HTML to markdown ([#79](https://github.com/pchuri/confluence-cli/issues/79)) ([c39f388](https://github.com/pchuri/confluence-cli/commit/c39f388d20da82846f06e27b322016688bcd6373))

## [1.27.3](https://github.com/pchuri/confluence-cli/compare/v1.27.2...v1.27.3) (2026-03-14)


### Bug Fixes

* add read:confluence-content.summary to required scopes documentation ([#78](https://github.com/pchuri/confluence-cli/issues/78)) ([9f7b70a](https://github.com/pchuri/confluence-cli/commit/9f7b70a4ba9665f8024103c55516c41df9357b9b)), closes [#76](https://github.com/pchuri/confluence-cli/issues/76) [#76](https://github.com/pchuri/confluence-cli/issues/76)

## [1.27.2](https://github.com/pchuri/confluence-cli/compare/v1.27.1...v1.27.2) (2026-03-13)


### Bug Fixes

* improve 401 error messages and document required scopes for scoped API tokens ([#77](https://github.com/pchuri/confluence-cli/issues/77)) ([e7e3e52](https://github.com/pchuri/confluence-cli/commit/e7e3e523d25413c1fe4e2a1dfccabfd4436476e5)), closes [#76](https://github.com/pchuri/confluence-cli/issues/76)

## [1.27.1](https://github.com/pchuri/confluence-cli/compare/v1.27.0...v1.27.1) (2026-03-11)


### Bug Fixes

* restrict config file permissions to owner only ([#72](https://github.com/pchuri/confluence-cli/issues/72)) ([25ec54d](https://github.com/pchuri/confluence-cli/commit/25ec54d80a55b2eba45a7d6adab2e2ae60e3cd4f))

# [1.27.0](https://github.com/pchuri/confluence-cli/compare/v1.26.0...v1.27.0) (2026-03-11)


### Features

* add read-only mode for safe AI agent usage ([#74](https://github.com/pchuri/confluence-cli/issues/74)) ([20de9de](https://github.com/pchuri/confluence-cli/commit/20de9de4ff96b4c8173ead62cc6bac88e07bcc6f)), closes [#73](https://github.com/pchuri/confluence-cli/issues/73)

# [1.26.0](https://github.com/pchuri/confluence-cli/compare/v1.25.1...v1.26.0) (2026-03-09)


### Features

* add multiple configuration profiles support ([#70](https://github.com/pchuri/confluence-cli/issues/70)) ([f83d8bf](https://github.com/pchuri/confluence-cli/commit/f83d8bfa549ef8d9784989f186ec7e05eed007e8)), closes [#69](https://github.com/pchuri/confluence-cli/issues/69) [#69](https://github.com/pchuri/confluence-cli/issues/69)

## [1.25.1](https://github.com/pchuri/confluence-cli/compare/v1.25.0...v1.25.1) (2026-03-05)


### Bug Fixes

* resolve CLI silently exiting when installed via npm/Homebrew ([#66](https://github.com/pchuri/confluence-cli/issues/66)) ([#67](https://github.com/pchuri/confluence-cli/issues/67)) ([e4f14a3](https://github.com/pchuri/confluence-cli/commit/e4f14a3fe39265d58e020da6ed7fb0c02fea1407))

# [1.25.0](https://github.com/pchuri/confluence-cli/compare/v1.24.1...v1.25.0) (2026-03-04)


### Features

* add recursive export and --overwrite flag ([#58](https://github.com/pchuri/confluence-cli/issues/58)) ([00aa839](https://github.com/pchuri/confluence-cli/commit/00aa8396cc0edd83a872a6d1dec0a96fb4511dfc))

## [1.24.1](https://github.com/pchuri/confluence-cli/compare/v1.24.0...v1.24.1) (2026-03-04)


### Bug Fixes

* move Homebrew formula update into CI/CD workflow ([#64](https://github.com/pchuri/confluence-cli/issues/64)) ([34b477b](https://github.com/pchuri/confluence-cli/commit/34b477be84596957a2f39900a5643cf45b9b46af))

# [1.24.0](https://github.com/pchuri/confluence-cli/compare/v1.23.0...v1.24.0) (2026-03-04)


### Features

* add configurable protocol support (http/https) ([#62](https://github.com/pchuri/confluence-cli/issues/62)) ([37ad206](https://github.com/pchuri/confluence-cli/commit/37ad20645afa35b744e6195afdf0e5acdf01b822)), closes [#59](https://github.com/pchuri/confluence-cli/issues/59)

# [1.23.0](https://github.com/pchuri/confluence-cli/compare/v1.22.0...v1.23.0) (2026-03-04)


### Features

* add Homebrew tap support ([#56](https://github.com/pchuri/confluence-cli/issues/56)) ([e7bfb38](https://github.com/pchuri/confluence-cli/commit/e7bfb38e1cbc2c63d878508c4623d6b46e2f47fe)), closes [#55](https://github.com/pchuri/confluence-cli/issues/55)

# [1.22.0](https://github.com/pchuri/confluence-cli/compare/v1.21.1...v1.22.0) (2026-03-03)


### Features

* adds unescape for nordic alphabets ([#54](https://github.com/pchuri/confluence-cli/issues/54)) ([7f834dd](https://github.com/pchuri/confluence-cli/commit/7f834ddbe6190588ef28d6044a3f51b4d3a5eb2b))

## [1.21.1](https://github.com/pchuri/confluence-cli/compare/v1.21.0...v1.21.1) (2026-03-03)


### Bug Fixes

* add required YAML frontmatter to SKILL.md ([#53](https://github.com/pchuri/confluence-cli/issues/53)) ([a427f90](https://github.com/pchuri/confluence-cli/commit/a427f90fc562264ec7f3c8cf98453c7d553a4810)), closes [#52](https://github.com/pchuri/confluence-cli/issues/52)

# [1.21.0](https://github.com/pchuri/confluence-cli/compare/v1.20.0...v1.21.0) (2026-02-27)


### Features

* add AI skill documentation and install-skill command ([#47](https://github.com/pchuri/confluence-cli/issues/47)) ([487a12e](https://github.com/pchuri/confluence-cli/commit/487a12e4a8ae1b61ece26951f087a8728ced08d3)), closes [#46](https://github.com/pchuri/confluence-cli/issues/46)

# [1.20.0](https://github.com/pchuri/confluence-cli/compare/v1.19.0...v1.20.0) (2026-02-26)


### Features

* add JSON output format to attachments command ([#45](https://github.com/pchuri/confluence-cli/issues/45)) ([b512ffb](https://github.com/pchuri/confluence-cli/commit/b512ffbea6cd083879f5030c10db72cef32302c2)), closes [#44](https://github.com/pchuri/confluence-cli/issues/44)

# [1.19.0](https://github.com/pchuri/confluence-cli/compare/v1.18.0...v1.19.0) (2026-02-20)


### Features

* add --cql flag to search command for raw CQL queries ([#40](https://github.com/pchuri/confluence-cli/issues/40)) ([311f5a9](https://github.com/pchuri/confluence-cli/commit/311f5a98bfd175c6b7902c55b4dd0687b2a0d8c0)), closes [#39](https://github.com/pchuri/confluence-cli/issues/39)

# [1.18.0](https://github.com/pchuri/confluence-cli/compare/v1.17.0...v1.18.0) (2026-02-15)


### Features

* add content property commands (list, get, set, delete) ([#38](https://github.com/pchuri/confluence-cli/issues/38)) ([506515d](https://github.com/pchuri/confluence-cli/commit/506515dd0c271e5385ede3a49225d4b4707f225d)), closes [#37](https://github.com/pchuri/confluence-cli/issues/37)

# [1.17.0](https://github.com/pchuri/confluence-cli/compare/v1.16.0...v1.17.0) (2026-02-13)


### Features

* add attachment upload and delete commands ([#36](https://github.com/pchuri/confluence-cli/issues/36)) ([ed62bb4](https://github.com/pchuri/confluence-cli/commit/ed62bb45468566c128f066016615048e31ed1775))

# [1.16.0](https://github.com/pchuri/confluence-cli/compare/v1.15.1...v1.16.0) (2026-02-13)


### Features

* Add move command to relocate pages ([#32](https://github.com/pchuri/confluence-cli/issues/32)) ([a37f9b8](https://github.com/pchuri/confluence-cli/commit/a37f9b83174ef08a6517fe279dcce1b39fc1fb1a))

## [1.15.1](https://github.com/pchuri/confluence-cli/compare/v1.15.0...v1.15.1) (2026-02-12)


### Bug Fixes

* parse page ID from pretty URLs ([#34](https://github.com/pchuri/confluence-cli/issues/34)) ([6f22cd5](https://github.com/pchuri/confluence-cli/commit/6f22cd5424aec11a330a3cc7faf9cbeccb943168))

# [1.15.0](https://github.com/pchuri/confluence-cli/compare/v1.14.0...v1.15.0) (2026-02-06)


### Features

* Add CLI flags to confluence init for non-interactive setup ([#30](https://github.com/pchuri/confluence-cli/issues/30)) ([09b6b85](https://github.com/pchuri/confluence-cli/commit/09b6b85a243da5ab86eb61a1a2376a64ce6979c7))

# [1.14.0](https://github.com/pchuri/confluence-cli/compare/v1.13.0...v1.14.0) (2026-02-03)


### Features

* add comments support to CLI ([d40de55](https://github.com/pchuri/confluence-cli/commit/d40de55573aa71409b3aa2743531f2a4cb5a4eda)), closes [#28](https://github.com/pchuri/confluence-cli/issues/28)

# [1.13.0](https://github.com/pchuri/confluence-cli/compare/v1.12.1...v1.13.0) (2026-01-08)


### Features

* add children command to list child pages ([#27](https://github.com/pchuri/confluence-cli/issues/27)) ([7e8b4ed](https://github.com/pchuri/confluence-cli/commit/7e8b4ed1b0ed69a7e1de52dfaf0c1ff36973f78b))

## [1.12.1](https://github.com/pchuri/confluence-cli/compare/v1.12.0...v1.12.1) (2025-12-31)


### Bug Fixes

* align README with CLI behavior ([#26](https://github.com/pchuri/confluence-cli/issues/26)) ([b24c7cf](https://github.com/pchuri/confluence-cli/commit/b24c7cf4a645383812a1cb7239b1db41ded77f8d))

# [1.12.0](https://github.com/pchuri/confluence-cli/compare/v1.11.1...v1.12.0) (2025-12-31)


### Features

* add page delete command ([#25](https://github.com/pchuri/confluence-cli/issues/25)) ([bc3e412](https://github.com/pchuri/confluence-cli/commit/bc3e412a6ccd0774d62ab0816a6c2735cbd470a4))

## [1.11.1](https://github.com/pchuri/confluence-cli/compare/v1.11.0...v1.11.1) (2025-12-17)


### Bug Fixes

* support children macro, improve macro handling, and filter attachments ([#23](https://github.com/pchuri/confluence-cli/issues/23)) ([15b721a](https://github.com/pchuri/confluence-cli/commit/15b721acdc296e72470ee438c9fe3470e09ae52e))

# [1.11.0](https://github.com/pchuri/confluence-cli/compare/v1.10.1...v1.11.0) (2025-12-12)


### Features

* Support for Confluence display URLs ([#20](https://github.com/pchuri/confluence-cli/issues/20)) ([3bda7c2](https://github.com/pchuri/confluence-cli/commit/3bda7c2aad8ec02dac60f3b7c34c31b549a31cce))

## [1.10.1](https://github.com/pchuri/confluence-cli/compare/v1.10.0...v1.10.1) (2025-12-08)


### Bug Fixes

* improve markdown export and attachment download ([#19](https://github.com/pchuri/confluence-cli/issues/19)) ([978275d](https://github.com/pchuri/confluence-cli/commit/978275dbe71eea83138bbd537ce7d4edda8180f8))

# [1.10.0](https://github.com/pchuri/confluence-cli/compare/v1.9.0...v1.10.0) (2025-12-05)


### Features

* export page with attachments ([#18](https://github.com/pchuri/confluence-cli/issues/18)) ([bdd9da4](https://github.com/pchuri/confluence-cli/commit/bdd9da474f13a8b6f96e64836443f65f846257a2))

# [1.9.0](https://github.com/pchuri/confluence-cli/compare/v1.8.0...v1.9.0) (2025-12-04)


### Features

* add attachments list and download command ([#17](https://github.com/pchuri/confluence-cli/issues/17)) ([fb3d4f8](https://github.com/pchuri/confluence-cli/commit/fb3d4f81a3926fec832a39c78f4eda3b4a22130a))

# [1.8.0](https://github.com/pchuri/confluence-cli/compare/v1.7.0...v1.8.0) (2025-09-28)


### Features

* make Confluence API path configurable ([#14](https://github.com/pchuri/confluence-cli/issues/14)) ([be000e0](https://github.com/pchuri/confluence-cli/commit/be000e0d92881d65329b84bad6555dcad0bbb455)), closes [#13](https://github.com/pchuri/confluence-cli/issues/13)

## [Unreleased]

### Added
- Make the Confluence REST base path configurable to support both `/rest/api` and `/wiki/rest/api`.

# [1.7.0](https://github.com/pchuri/confluence-cli/compare/v1.6.0...v1.7.0) (2025-09-28)


### Features

* support basic auth for Atlassian API tokens ([#12](https://github.com/pchuri/confluence-cli/issues/12)) ([e80ea9b](https://github.com/pchuri/confluence-cli/commit/e80ea9b7913d5f497b60bf72149737b6f704c6b8))

# [1.6.0](https://github.com/pchuri/confluence-cli/compare/v1.5.0...v1.6.0) (2025-09-05)


### Features

* Add copy-tree command for recursive page copying with children ([#9](https://github.com/pchuri/confluence-cli/issues/9)) ([29efa5b](https://github.com/pchuri/confluence-cli/commit/29efa5b2f8edeee1c5072ad8d7077f38f860c2ba))

# [1.5.0](https://github.com/pchuri/confluence-cli/compare/v1.4.1...v1.5.0) (2025-08-13)


### Features

* Align README with implementation and fix update command ([#7](https://github.com/pchuri/confluence-cli/issues/7)) ([87f48e0](https://github.com/pchuri/confluence-cli/commit/87f48e03c6310bb9bfc7fda2930247c0d61414ec))

## [1.4.1](https://github.com/pchuri/confluence-cli/compare/v1.4.0...v1.4.1) (2025-06-30)


### Bug Fixes

* correct version display in CLI ([#6](https://github.com/pchuri/confluence-cli/issues/6)) ([36f8419](https://github.com/pchuri/confluence-cli/commit/36f8419b309ae1ff99fa94c12ace9a527ee3f162))

# [1.4.0](https://github.com/pchuri/confluence-cli/compare/v1.3.2...v1.4.0) (2025-06-30)


### Features

* Enhanced Markdown Support with Bidirectional Conversion ([#5](https://github.com/pchuri/confluence-cli/issues/5)) ([d17771b](https://github.com/pchuri/confluence-cli/commit/d17771b40d8d60ed68c0ac0a3594fed6b9a4e771))

## [1.3.2](https://github.com/pchuri/confluence-cli/compare/v1.3.1...v1.3.2) (2025-06-27)


### Bug Fixes

* resolve merge conflict in CHANGELOG.md ([8565c1a](https://github.com/pchuri/confluence-cli/commit/8565c1a90243663f206285e5af3616541ee1a1d0))

## [1.3.1](https://github.com/pchuri/confluence-cli/compare/v1.3.0...v1.3.1) (2025-06-27)


### Bug Fixes

* clean up duplicate CHANGELOG entries ([0163deb](https://github.com/pchuri/confluence-cli/commit/0163deb7f007e1d64ce4693eb8e86280d27eb6cc))

# [1.3.0](https://github.com/pchuri/confluence-cli/compare/v1.2.0...v1.3.0) (2025-06-27)


### Bug Fixes

* improve format handling based on production testing ([820f9cd](https://github.com/pchuri/confluence-cli/commit/820f9cdc7e59b6aa4b676eda6cff7e22865ec8fb))


### Features

* implement page creation and update capabilities ([3c43b19](https://github.com/pchuri/confluence-cli/commit/3c43b19765f94318d01fea3a22b324ada00a77d1))

# [1.2.1](https://github.com/pchuri/confluence-cli/compare/v1.2.0...v1.2.1) (2025-06-27)


### Bug Fixes

* **format handling**: improve compatibility across Confluence instances
  - Switch from 'html' macro to 'markdown' macro for better compatibility
  - Change HTML processing to direct Storage format (no macro wrapper)
  - Add markdownToNativeStorage method for alternative conversion
  - Fix issues discovered during production testing in real Confluence environments

# [1.2.0](https://github.com/pchuri/confluence-cli/compare/v1.1.0...v1.2.0) (2025-06-27)


### Features

* **page management**: add page creation and update capabilities ([#2](https://github.com/pchuri/confluence-cli/issues/2)) ([b814ddf](https://github.com/pchuri/confluence-cli/commit/b814ddfd056aeac83cc7eb5d8d6db47ba9c70cdf))
  - `confluence create` - Create new pages with support for Markdown, HTML, and Storage formats
  - `confluence update` - Update existing page content and titles
  - `confluence edit` - Export page content for editing workflow
  - Support for reading content from files or inline
  - Markdown to Confluence Storage format conversion
* **content formats**: support multiple input formats
  - Markdown format with automatic conversion using `markdown` macro
  - HTML format with direct Storage format integration
  - Native Confluence Storage format
* **examples**: add sample files and demo scripts for new features

### Breaking Changes

* None - all new features are additive

# [1.1.0](https://github.com/pchuri/confluence-cli/compare/v1.0.0...v1.1.0) (2025-06-26)


### Features

* add analytics tracking to spaces command ([265e8f4](https://github.com/pchuri/confluence-cli/commit/265e8f42b5ba86fb50398e8b1fcfd1d85fcc54d9))
* add community feedback and analytics infrastructure ([a7ff6e8](https://github.com/pchuri/confluence-cli/commit/a7ff6e87cdc92d98f3d927ee98fac9e33aedbaae))

# 1.0.0 (2025-06-26)


### Bug Fixes

* add explicit permissions for GitHub Actions ([fa36b29](https://github.com/pchuri/confluence-cli/commit/fa36b2974b1261c144a415ced324383b35a938fb))
* add NODE_AUTH_TOKEN for npm authentication ([2031314](https://github.com/pchuri/confluence-cli/commit/2031314ad01fc1d9b4f9557a3d1321a046cad8f3))
* resolve eslint errors and npm publish warnings ([b93285e](https://github.com/pchuri/confluence-cli/commit/b93285ee098d96c8b750dbf2be5a93f28f44706c))


### Features

* initial release of confluence-cli ([ec04e06](https://github.com/pchuri/confluence-cli/commit/ec04e06bb0c785dcff84dabcafeeb60bf9e1658f))

# Confluence CLI Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2025-06-26

### Added
- Initial release of Confluence CLI
- Read Confluence pages by ID or URL
- Search functionality with customizable limits
- Page information display
- List all Confluence spaces
- Interactive configuration setup
- Environment variable support
- HTML and text output formats
- Comprehensive README with examples
- MIT License

### Features
- `confluence init` - Interactive configuration setup
- `confluence read <pageId>` - Read page content with format options
- `confluence info <pageId>` - Display page information
- `confluence search <query>` - Search pages with optional limit
- `confluence spaces` - List all available spaces

### Dependencies
- commander for CLI framework
- axios for HTTP requests
- chalk for colored output
- inquirer for interactive prompts
- html-to-text for content conversion
- ora for loading indicators
