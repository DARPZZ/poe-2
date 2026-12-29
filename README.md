# PoE2 Appraiser for Windows

The native Rust desktop app uses egui and eframe. Run `target\release\poe2-appraiser.exe` after building, or extract the executable from the Windows desktop workflow artifact. The app embeds the catalog, trade stats, icon and offline market snapshots. It runs without a local server, Node.js or a browser runtime.

## Build and test

Use Windows x64, rustup with the stable MSVC toolchain, Visual Studio C++ build tools and a Windows SDK.

```powershell
rustup toolchain install stable-x86_64-pc-windows-msvc
.\build-desktop.ps1 -Test -Run
```

Omit `-Run` for a build without launching. The script selects MSVC even if rustup defaults to GNU. It handles Windows installations where only the OneCore C runtime libraries are available.

## Using the app

- **F1 Appraise**. Hover over an English item in game, press Ctrl+C, switch back and press Ctrl+V. Try **Example** for a sample ring. Enable auto-read to check for copied item text when the window regains focus on this page.
- Drop an image, choose **Open image** or click **Paste** for a screenshot. Recognition uses local Windows OCR. Install English OCR under Windows language options for best results. Check the source text before reappraising.
- Review modifier tiers, listing estimates, crafting projections and shopping costs. The trade button opens a search in your browser and sends the selected search filters to the official trade site. A listing estimate is a guide, not a confirmed sale.
- **F2 Market**. Filter with /, add favorites to the watchlist, and inspect prices, trends and time-of-day patterns in local time.
- **F3 Arbitrage**. Adjust starting currency, number of trades, fees and liquidity. Inspect each leg and check current exchange rates in game before trading. The app does not execute trades.

The app loads saved data or bundled snapshots immediately. It checks poe.ninja and poe2scout in the background when quotes are six hours old. **Refresh now** starts a manual update. Disable auto-refresh to prevent scheduled requests. A failed price fetch keeps existing data and schedules a retry after 30 minutes. Hourly history can take several minutes to update. Set the environment variable `POE2_LEAGUE` before launch to specify the league for the next refresh.

## Development

- `desktop/lib.rs` exposes the parser, advisor, crafting simulation, price model, market analysis, exchange graph, trade queries and feed clients.
- `desktop/main.rs` starts the Terminal desktop interface. The old React/Vite client and its alternate designs remain available separately. Its deployment workflow is independent of the Windows build.
- `desktop/assets/` contains the native reference catalog extracted from the TypeScript data. Edit the JSON directly when updating the desktop catalog. Web catalog changes do not propagate automatically.
- The desktop and web builds share `public/*.json`, `public/icons/icon-192.png` and `src/data/trade-stats.json`. Changes to these files take effect in the next build.

Build the optional Rust maintenance utility and preview data updates with these commands.

```powershell
.\build-desktop.ps1 -Updater
.\target\release\examples\update-data.exe prices
.\target\release\examples\update-data.exe stats
```

Append `--write` to replace the corresponding repository snapshots. Rebuild the desktop app to embed them. Regular in-app refreshes only affect the local app cache.

For an optional recognition test, set `POE2_OCR_SAMPLE` to an English tooltip image containing an Item Level or Rarity line. Run the ignored `windows_recognizes_item` test with the MSVC toolchain. All other tests run offline with `-Test`.
