## [1.1.1](https://github.com/AlexSwensen/shortlink/compare/v1.1.0...v1.1.1) (2026-11-29)

### Bug Fixes

* guard locked links against rowid and null id replacement ([3512c4b](https://github.com/AlexSwensen/shortlink/commit/3512c4b8cd5f5c13118b72a7f0c27e6d9735ed51))
* pick an unused rowid without overflowing when repairing rowid -1 ([d8db933](https://github.com/AlexSwensen/shortlink/commit/d8db933c7ad0d45c0de61d93f17dd9d502dc2f96))
* reserve rowid -1 for unlocked links and pin released migrations ([18ce1e8](https://github.com/AlexSwensen/shortlink/commit/18ce1e858c9ba1f8ec882c94ab565da9702eff0f))

## [1.1.0](https://github.com/AlexSwensen/shortlink/compare/v1.0.0...v1.1.0) (2026-11-28)

### Features

* add permanent link locking ([79755af](https://github.com/AlexSwensen/shortlink/commit/79755afeb1eb54a5b4869b434f58c5c17985f214))

### Bug Fixes

* close lock bypasses via null and replace conflict resolution, make delete atomic ([3e0443d](https://github.com/AlexSwensen/shortlink/commit/3e0443dca71be1c54b479611b150ef918e0db323))

## 1.0.0 (2026-11-28)

### Features

* add url shortener with admin dashboard, analytics, ci and unraid support ([b0d8d13](https://github.com/AlexSwensen/shortlink/commit/b0d8d133f31972f8fc1c6bd243cf23a78ee15b66))

### Bug Fixes

* address review feedback on sign-up race, secrets, clicks, stats and a11y ([88a8410](https://github.com/AlexSwensen/shortlink/commit/88a84109dcf5a9b7a9627e5e23706d664d1ba31e))
* choose the analytics link by position instead of the dom value ([d3be66f](https://github.com/AlexSwensen/shortlink/commit/d3be66fc631a689a47a7d62061494580941db194))
* create the database folder on start, whole-number chart ticks, node-only instrumentation ([c564911](https://github.com/AlexSwensen/shortlink/commit/c5649116f415ee0033c88ada7e90f019af7c03f4))
* handle slug races, dst-safe day buckets and unique secret temp files ([34c2ddb](https://github.com/AlexSwensen/shortlink/commit/34c2ddb7193a69cf183c91a7ed53b3dfc9ba72b3))
