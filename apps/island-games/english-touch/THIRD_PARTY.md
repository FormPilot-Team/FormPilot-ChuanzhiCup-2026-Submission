# 指尖单词探险 · 资源和第三方许可

接入平台后，识别组件统一换成平台自带的 MediaPipe Tasks Vision 0.10.35 和本机模型文件，运行时不联网；下面列出的是游戏单独运行时的依赖。

## 美术

海岛教室、动物水果和食物日用品两张 5×4 水彩风格图集均为本项目使用图像生成工具制作，压缩为 classroom.webp、nature.webp 与 daily.webp。图标按 iconKey 定位，绘本纸卡、浮动木牌、气泡、箭头和印章由 CSS 与文本符号绘制。无商业词书配图或教材扫描件。

## 手部识别及声音

- [MediaPipe Hands](https://github.com/google-ai-edge/mediapipe) 使用 [npm 0.4.1675469240](https://registry.npmjs.org/@mediapipe/hands/0.4.1675469240)，JS、WASM、模型由同版本 jsDelivr 路径运行时加载，不随仓库分发。[Apache-2.0 全文](LICENSES/Apache-2.0.txt)。
- 英文发音使用浏览器 Web Speech API。上一版使用 Flite 2.2 的 CMU US SLT 声音，本版未打包其音频或库。保留[上版完整许可文件](FLITE-COPYRIGHT.txt)，[Flite 项目](https://github.com/festvox/flite)。

## 词书及例句

启蒙与小学的选词、主题、中文和例句为项目整理编写。音标及中学、四级词汇来自 [ECDICT 固定版本](https://github.com/skywind3000/ECDICT/tree/39cfb9672c0906b63569e0453c2e6abfb9ab182a)，以 ecdict.csv 的 zk、gk、cet4 标签、词频及例句可用性筛选，整理音标、缩短释义，部分义项和例句另行编写。无运行时查词请求。下附[该版本 MIT 许可](https://github.com/skywind3000/ECDICT/blob/39cfb9672c0906b63569e0453c2e6abfb9ab182a/LICENSE)全文。

部分英文例句来自 [Princeton WordNet 3.0](https://wordnet.princeton.edu/)，通过 [NLTK 语料镜像](https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/corpora/wordnet.zip) 的 data.noun、data.verb、data.adj、data.adv 抽取，按词形、词性筛选，调整首字母、标点及部分例句。未使用 NLTK 运行库。随附 [WordNet 完整许可](LICENSES/WordNet.txt)。

### ECDICT

MIT License

Copyright (c) 2025 Linwei

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### WordNet 3.0

WordNet Release 3.0

This software and database is being provided to you, the LICENSEE, by
Princeton University under the following license.  By obtaining, using
and/or copying this software and database, you agree that you have
read, understood, and will comply with these terms and conditions.:

Permission to use, copy, modify and distribute this software and
database and its documentation for any purpose and without fee or
royalty is hereby granted, provided that you agree to comply with
the following copyright notice and statements, including the disclaimer,
and that the same appear on ALL copies of the software, database and
documentation, including modifications that you make for internal
use or for distribution.

WordNet 3.0 Copyright 2006 by Princeton University.  All rights reserved.

THIS SOFTWARE AND DATABASE IS PROVIDED "AS IS" AND PRINCETON
UNIVERSITY MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
IMPLIED.  BY WAY OF EXAMPLE, BUT NOT LIMITATION, PRINCETON
UNIVERSITY MAKES NO REPRESENTATIONS OR WARRANTIES OF MERCHANT-
ABILITY OR FITNESS FOR ANY PARTICULAR PURPOSE OR THAT THE USE
OF THE LICENSED SOFTWARE, DATABASE OR DOCUMENTATION WILL NOT
INFRINGE ANY THIRD PARTY PATENTS, COPYRIGHTS, TRADEMARKS OR
OTHER RIGHTS.

The name of Princeton University or Princeton may not be used in
advertising or publicity pertaining to distribution of the software
and/or database.  Title to copyright in this software, database and
any associated documentation shall at all times remain with
Princeton University and LICENSEE agrees to preserve same.
