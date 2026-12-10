# Site fonts

- [Inter 4.1](https://github.com/rsms/inter/releases/tag/v4.1), `InterVariable.ttf` and `InterVariable-Italic.ttf` from the release archive. [OFL notice](../../../public/licenses/Inter-OFL.txt).
- [Source Han Sans SC 2.005](https://github.com/adobe-fonts/source-han-sans/releases/tag/2.005R), [SourceHanSansSC-VF.ttf](https://raw.githubusercontent.com/adobe-fonts/source-han-sans/2.005R/Variable/TTF/SourceHanSansSC-VF.ttf). The web subsets use the name Miafetta Sans SC under Adobe's Reserved Font Name terms. [OFL notice](../../../public/licenses/Source-Han-Sans-OFL.txt).
- [JetBrains Mono 2.304](https://github.com/JetBrains/JetBrainsMono/releases/tag/v2.304), `JetBrainsMono[wght].ttf` and `JetBrainsMono-Italic[wght].ttf` from `fonts/variable`. [OFL notice](../../../public/licenses/JetBrains-Mono-OFL.txt).
- [Maple Mono NF CN 7.9](https://github.com/subframe7536/maple-font/releases/tag/v7.9), the Regular, Bold and Italic TTF files in `MapleMono-NF-CN-unhinted.zip`. [OFL notice](../../../public/licenses/Maple-Mono-OFL.txt).

Place the upstream TTFs in the same directory. Inter and JetBrains Mono supply Latin characters. The CJK families cover the site's characters and the GB2312 Han set in the regular faces. Maple's private-use Nerd Font symbols load separately. Regenerate the subsets when the site's character set or the upstream releases change.

```sh
python -m pip install 'fonttools[woff]==4.69.1'
python scripts/subset-fonts.py /path/to/upstream-fonts
```

The script needs Python 3.12 or later. Astro gives the WOFF2 assets content-hashed URLs. The browser loads subsets by Unicode range. JetBrains Mono's Latin advances are 0.6 em and Maple Mono NF CN's Han advances are 1.2 em. The Maple Mono OFL notice also covers the font download offered in an article.
