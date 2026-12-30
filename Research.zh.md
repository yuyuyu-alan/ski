# 单板后空翻的动作来源与核查

## 3.1 版视频来源核查

**本轮从两个视频集下载并抽查了 4 段无声样本，仍未找到可公开直接下载、能核实该次实拍至少 120 fps 的完整雪地单板后空翻原片。** 下载前检查了音视频轨道，下载后用 ffprobe 复核。抽帧可能遗漏短动作，结论仅限所查样本。

| 样本 | 文件与画面 |
| --- | --- |
| DAVIS 2017 [单板序列](https://github.com/davisvideochallenge/davis-2017/blob/master/data/db_info.yaml#L724)与[转码文件](https://huggingface.co/datasets/emirkisa/DAVIS-2017-480p-mp4/blob/main/snowboard_raw_24fps.mp4) | 854 × 480，共 66 帧。每隔 4 帧查看，滑手抬板转体后屈膝落雪，未见倒立。[发布者](https://huggingface.co/datasets/emirkisa/DAVIS-2017-480p-mp4)说明用 JPEG 序列编码，24 fps 是编码速率。 |
| [Inter4K](https://alexandrosstergiou.github.io/datasets/Inter4K/) 的 [49](https://huggingface.co/datasets/Shilin-LU/Inter4k/blob/main/Inter4K/60fps/UHD/49.mp4)、[150](https://huggingface.co/datasets/Shilin-LU/Inter4k/blob/main/Inter4K/60fps/UHD/150.mp4) 和 [817](https://huggingface.co/datasets/Shilin-LU/Inter4k/blob/main/Inter4K/60fps/UHD/817.mp4) | 从 [1,000 条自动描述](https://huggingface.co/datasets/ermu2001/Inter4kPllavaRecaption/blob/main/recaption_results/recaption_inter4k/inference_results.json)筛选。三段均为 3840 × 2160、300 帧，平均 59.94 fps。每秒约抽两帧，分别看到山顶集结、远景滑行和多人转弯，未能确认连续后翻和落地。 |

另按关键词检索了 [Filmsupply 站点索引](https://www.filmsupply.com/sitemap.xml)的 95 份片段清单，共 944,376 个网址。以下动作依据供稿说明，未观看原片。

- [Snowboarders and skiers 1000fps](https://www.filmsupply.com/shoots/snowboarders-and-skiers-1000fps/24234) 系列的 [859304](https://www.filmsupply.com/clips/snowboard-rider-in-full-snowboarding-gear-soaring-high-above-the-snowy-mountain-on-a-sunny-day-performing-multiple-somersaults-in-midair-during-an-impressive-stunt/859304) 描述为多周翻转，[859319](https://www.filmsupply.com/clips/snowboard-rider-in-full-snowboarding-gear-launching-high-into-the-air-at-midday-on-a-sunny-winter-day-in-the-mountains-performing-a-double-flip-followed-by-a-spin-before-landing-on-the-snowy-slope/859319) 为双翻后接转体。两段交付均为 23.976 fps。系列名称无法证实具体镜头的实拍帧率或翻转方向。
- [山村后空翻 1026331](https://www.filmsupply.com/clips/snowboarder-rides-down-a-snowy-path-between-rustic-stone-buildings-and-lands-a-backflip-off-a-snow-ramp/1026331) 明确写到起跳、后翻和落地。平台列出 12 秒、25 fps，未列拍摄速率。[平台条款](https://www.filmsupply.com/faq)说明可下载带水印预览，正式素材按项目授权，未见上述相机原片的公开直链。

研究资料中，[SkiTech](https://doi.org/10.1145/3606038.3616151) 主要使用模拟器，[自由式单板转动测量](https://doi.org/10.1016/j.measen.2025.101872)记录的是蹦床动作。[SportsSloMo-CVS](https://arxiv.org/html/2604.10554v1) 用投影器重拍既有画面，无法证明现场拍摄速率。

DAVIS 转码版标注 CC BY-NC 4.0，[Inter4K 许可](https://raw.githubusercontent.com/alexandrosstergiou/Inter4K/main/licence.txt)为 CC BY-NC-SA 4.0。4 段样本仅用于核查，未加入游戏。

### 3.1 的实拍重建与验证

在 [Snowboard Addiction 的 Wildcat 无声片段](https://progresspedia.org/content-images/snowboarding/wildcat.mp4)上重新提取局部运动。视频只拍到一次翻转，游戏合成第二周。800 × 450 的公开文件以 24 fps 播放，未证实相机拍摄帧率、剪辑慢放倍数或商业使用许可。工程保留测量值与独立游戏角色，未附原片。

第 80–106 帧覆盖松手、着雪和部分回弹。以原有标注为中心取九个采样点，向前后各跟踪最多三帧。每一步用反向光流回到出发点，闭环偏差不得超过 1.25 像素，还检查图像块差异和同组轨迹的一致性。保留 1,169 条位移测量，汇总为 277 个约束。它们与原标注相关，不能按独立样本计算。重新求解相机及第 12–110 帧的三维关节，按第 90 帧对齐触雪。恢复动作重定时为每游戏秒 48 个样本。

下面先隐藏指定帧的标注及由其派生的跟踪数据，再拟合可见点。数字为二维重投影的均方根误差，单位为像素。

| 检查方式 | 点数 | 3.0 | 3.1 |
|---|---:|---:|---:|
| 触雪后 0–180 ms，交替隐藏第 90–98 帧的奇数帧和偶数帧 | 99 | 3.283 | 3.159 |
| 同一窗口仅看身体 | 63 | 2.742 | 2.729 |
| 隐藏第 83、85、87、89、100、102、104 帧 | 77 | 4.581 | 4.483 |
| 隐藏第 32、56、86、94 帧 | 50 | 10.548 | 10.511 |
| 连续隐藏第 87–92 帧 | 66 | 5.436 | 5.278 |
| 连续六帧仅看身体 | 42 | 4.817 | 5.321 |

前四项参与了同一镜头的参数选择，首 180 ms 身体点的中位偏差由 2.041 略升至 2.078 像素。最后两项在选定参数后另测，连续缺帧时身体点预测变差。这些数字不能验证真实三维深度、动作时间或其他镜头的精度。

## 3.0 版视频来源核查

**本轮新增 22 个来源的 27 段无声样本，仍未找到可公开直接下载、能核实实拍至少 120 fps 的完整雪地单板后空翻原片。** 筛选 [SloMo-44K](https://huggingface.co/datasets/james020619/SloMo-44K/tree/main/metadata) 时排除了往期 46 段样本。用 ffprobe 复核新样本的轨道和帧数后，每段均匀抽查 9 帧，发现疑似后翻时再查看相邻画面。

| 来源 | 画面与拍摄证据 |
| --- | --- |
| [雪崖后翻样本](https://huggingface.co/datasets/james020619/SloMo-44K/blob/main/videos/train/30/youtube_ylURMDgOliY_4800_4982_0_720_0_1280.mp4) | 可直接下载。画面可见起跳、收腿和向后倒转，在落地前结束。720p 转码文件共 182 帧，播放为 29.97 fps。[论文第 3.3 节](https://arxiv.org/html/2604.21931v1#S3.SS3)说明速度由模型估算，无法据此确认原始拍摄速率。 |
| [Sony Action Cam 测试](https://vimeo.com/56853376)与[研究样本](https://huggingface.co/datasets/james020619/SloMo-44K/blob/main/videos/train/28/vimeo_56853376_21_242_0_720_0_1280.mp4) | 作者注明以 120 fps 测试，样本共 221 帧，播放为 30 fps。单板滑手起跳转体，身体没有倒转。原页面关闭下载。 |
| [X Games 夜间 U 型池](https://vimeo.com/386401233)与 [Skipass 双周后翻合辑](https://www.skipass.com/videos/sylvain-tozzini-2017-snowboa.html) | 前者 3 段样本均为 1080p、23.98 fps。后者同时标注后翻、双周和转体。两者均未列出对应镜头的拍摄速率。 |
| Niconico [GoPro2](https://www.nicovideo.jp/watch/sm16616120)、[GoPro4](https://www.nicovideo.jp/watch/sm25212357) 和[白马后翻教学](https://www.nicovideo.jp/watch/sm15535096) | 32 组检索返回 92 条记录，去重后 65 条。前两条作者均标注 120 fps，分别为头戴测试和失败跳跃。教学片未注明拍摄帧率。 |
| 爱给网 [A40844914](https://www.aigei.com/item/ps73758_di_xing.html) 与 [A40842609](https://www.aigei.com/item/ps73755_di_xing.html) | 公开截图可见起跳、倒立、落雪，间隔截图无法确认旋转方向和轴线。两段均列 1080p、12 秒，未列拍摄帧率。 |
| PIXTA [121982232](https://pixta.jp/footage/121982232) 与 [121966600](https://pixta.jp/footage/121966600) | 供稿者均标注实拍 1,000 fps，付费交付版本均为 25 fps。条目描述为沿坡滑行和向镜头扬雪，未提及后翻。 |
| 卡内基梅隆大学 [NfS 论文](https://arxiv.org/pdf/1703.05884)与[序列索引](https://github.com/visionml/pytracking/blob/master/pytracking/evaluation/nfsdataset.py) | 100 段均标注 240 fps。索引未列出雪地单板后翻，本轮只查了目录，未逐段查看画面。 |

播放或交付帧率只描述对应文件。实拍速率还需核对该次试跳的相机元数据或采集记录。公开下载也不等于获得商用或再分发许可。新增样本仅供核查，未加入游戏。

### 摄影团队、比赛记录与供稿目录

以下只核对公开网页、原作者说明和下载设置，动作均按原文描述，未解码音视频。

| 新来源 | 核查结果 |
| --- | --- |
| [Alamy 2W6N9DH](https://www.alamy.com/video/slow-motion-snowboarder-jumps-off-a-kicker-and-does-an-acrobatic-flip-trick-589308877.html) | Prostock 供稿说明明确写到斯洛文尼亚雪台单板后空翻，拍摄日期为 2021 年 12 月 2 日。视频长 28 秒，1080p 与 4K MOV 交付均为 25 fps。未列实拍帧率，使用受[商业素材库授权条款](https://www.alamy.com/video-license-details/)限制。 |
| [Brain Farm 的 Phantom 摄影样片](https://vimeo.com/10268342) 与 [VICE 制作报道](https://www.vice.com/en/article/brain-farm-phantom-reel/) | 作者说明有 1,000 fps 镜头，Vimeo 关闭下载。摄影团队测试了滑板、冲浪和自然场景，未找到对应雪地单板后空翻的拍摄记录。 |
| [Revelstoke 2026 训练报道](https://www.snowboard.international/news/natural-selection-revelstoke-2026-live-today/)与[决赛报道](https://www.snowboard.international/news/zoi-sadowski-synnott-and-nils-mindnich-crowned-champions-at-yeti-natural-selection-revelstoke/) | 前者记录同一滑手在 Intimidator 跳台先做单周、后做双周。后者记载其决赛以双周后空翻开场。两页均未给出对应镜头的原片直链或采集参数。 |
| [Baqueira Beret 2026](https://www.snowboard.international/news/the-2026-freeride-world-tour-by-peak-performance-kicks-off-in-style-at-the-baqueira-beret-pro/) 与 [Verbier 赛果](https://www.snowboard.international/news/yeti-xtreme-verbier-by-honda-results/) | 前者明确写到直体后翻。后者记载滑手落稳后继续滑行，临近终点再次后翻，两次翻转分属不同跳跃。未列实拍帧率或原片下载。 |
| [ThirtyTwo 技术展示](https://www.snowboard.international/news/thirtytwo-welcomes-patrick-hofmann/) | 提到单脚双周后翻和压板头后翻。未见目标动作的原片下载和实拍帧率记录。 |

### 本次实际使用的动作

3.0 继续采用 [Snowboard Addiction 的 Wildcat 无声片段](https://progresspedia.org/content-images/snowboarding/wildcat.mp4)。沿用 2.9 的 619 个手工标记与 416 个光流点，先校准两侧雪靴外壳标记，再重新估计单机位相机与 99 帧三维关节。固定器位置和双踝不随校准移位。游戏采用第 20–90 帧的翻转，以及第 82–110 帧的松手和落雪。原片只有一周，双周的另一圈由游戏合成。24 fps 是文件播放速率，游戏中的恢复动作按每秒 48 个样本重定时，这两者都无法证明原始相机帧率。

交替隐藏第 90–98 帧中的奇数帧、偶数帧及由它们派生的跟踪点，分别从头重新校准与拟合，避免用待验证观测估计靴壳位置。99 个手工点各验证一次。画幅为 800 × 450，以下指同一段视频上预测位置与标记位置之间的二维距离，单位为像素。

| 留出验证 | 2.9 均方根 | 3.0 均方根 | 2.9 中位数 | 3.0 中位数 |
|---|---:|---:|---:|---:|
| 游戏触雪后前 180 ms，全部 99 个点 | 3.821 | 3.283 | 2.592 | 2.378 |
| 同一窗口，去掉雪板和靴壳后的 63 个点 | 2.907 | 2.742 | 2.198 | 2.041 |
| 另隐藏第 32、56、86、94 帧，共 50 个点 | 10.964 | 10.548 | 6.697 | 6.734 |

第一组均方根误差减小 14.1%，第三组中位数略有升高。单机位下的遮挡和深度仍受模型约束。该结果无法证实真实三维位置、触雪的物理时刻或新视频上的误差。可用动作包中的 wildcat/validate.py 和随附观测表复算。视频商用权尚未核实，文件本身和音轨均未收录。

## 2.9 版结论

**本轮核查了 41 段新样本、22 张高速视频数据集样图、比赛报道及素材库。仍未找到能公开下载且能独立核实实拍至少 120 fps 的真实单机位雪地单板后空翻。** 慢放、插帧和转码都会影响播放帧率。核实拍摄速率需要对应这次试跳的相机元数据或采集记录。

### 抓板动作

2.9 版逐帧重新核对了 [Progresspedia 的 Wildcat 教程](https://progresspedia.org/courses/snowboarding/wildcat/)中的抓板动作。侧面镜头能看清起跳、倒转、抓板、展开和落雪。[无声 MP4](https://progresspedia.org/content-images/snowboarding/wildcat.mp4) 为 800 × 450，共 111 帧，播放速率 **24 fps**。原始拍摄速率和商业改编许可均未证实。教程注明视频来自 [Snowboard Addiction](https://snowboardaddiction.com/blogs/training-education/how-to-wildcat-on-a-snowboard)。[文章许可](https://progresspedia.org/terms/)不能单独证明视频授权，[雪校条款](https://snowboardaddiction.com/policies/terms-of-service)限制教学视频的商业使用。

视频从第 0 帧起算，重建采用第 12–110 帧，共 99 帧。在 52 个姿态上手工标注 619 个二维点，双向跟踪补充 416 个点，共 1,035 个观测。已重新核对松手段的头盔和雪板位置，第 78–110 帧逐帧标记。估计第 90 帧触雪。镜头只记录了一周，**双周的第二圈仍由游戏生成**。旧版 [GIPHY 参考](https://giphy.com/gifs/redbull-3o6gaYpCy25SPkchSE)的测量数据已存档。详见 [Wildcat 重建说明](Engine/cut/motion/wildcat/CREDITS.txt)。

### 保留的直体与地面动作

- **直体单周**沿用 2.7 版拟合结果。[Hemsedal Backflip 120 fps 2015](https://vimeo.com/127430479) 的作者在标题中标注 120 fps，公开慢放版为 30 fps。下载关闭，无法独立核实拍摄速率。播放器第 276–510 帧中，40 个姿态共手工标注 496 个点，双向光流补充 2,240 个点，合计 2,736 个观测。[重建方法](Engine/cut/motion/layout/CREDITS.txt)
- **滑行、起跳和落地**采用 Jinglun Yu 的 [S1C2.xlsx](https://ndownloader.figshare.com/files/61601131)。[Yu 等人的研究](https://pmc.ncbi.nlm.nih.gov/articles/PMC13618448/)用两台 500 fps 相机和 240 Hz 惯性动捕系统记录雪地 U 型池的正面转体 360°。[公开数据集](https://doi.org/10.6084/m9.figshare.31240120.v1)仅收录 16 份工作簿，没有视频。游戏截取起跳和落地附近的动作，平滑后按 120 Hz 采样。[处理方法与署名](Engine/cut/motion/halfpipe/CREDITS.txt)

Yu 数据集的 [Figshare 文件清单](https://api.figshare.com/v2/articles/31240120)中，许可字段为空。[DataCite 的第 1 版 DOI 记录](https://api.datacite.org/dois/10.6084/m9.figshare.31240120.v1)明确列出 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。游戏依据这份数据集版本记录署名并说明修改。

两段单机位视频都只用于观察动作，深度和遮挡部位靠估算。游戏不收录原始画面、滑手肖像或音轨。验证结果见 [README](README.md)。

## 2.9 版新增核查

### 运动视频与作者拍摄记录交叉核对

从 [SloMo-44K 清单](https://huggingface.co/datasets/james020619/SloMo-44K/tree/main/metadata)筛选出 399 段冬季或单板相关片段，对应 208 个 Vimeo 编号。重新查询作者公开元数据，176 个返回有效结果，32 个未取得。选择 24 个来源共 41 段公开样本，不含前版 5 段。先按字节范围读 MP4 轨道表，确认单视频轨且无音轨后下载，再用 ffprobe 核实，每段按时间均匀抽查九帧。部分镜头另做放大检查。

| 原作者记录 | 本轮查到的画面及局限 |
| --- | --- |
| [Evin Kiel，Double Cork 1260](https://vimeo.com/20144514) | [公开样本](https://huggingface.co/datasets/james020619/SloMo-44K/blob/main/videos/train/3/vimeo_20144514_106_696_0_720_0_1280.mp4) 1280 × 720，590 帧，30 fps。斜轴转体，标题注明 Twixtor，画面有 RE:Vision 标识。缺少独立采集记录，不能充当连续两次纯后空翻实拍。 |
| [Peter Vidlicka，Gardena](https://vimeo.com/73319867) | 明确 GoPro HERO3 Black、720p 120 fps。[样本一](https://huggingface.co/datasets/james020619/SloMo-44K/blob/main/videos/train/34/vimeo_73319867_142_321_0_720_0_1280.mp4) 179 帧，[样本二](https://huggingface.co/datasets/james020619/SloMo-44K/blob/main/videos/train/19/vimeo_73319867_506_727_0_720_0_1280.mp4) 221 帧，均为 30 fps。作者标为 Frontflips，放大画面可见两脚分离，没有穿戴雪板，向前翻且落地失衡。 |
| [Brady Bell，Grand Targhee](https://vimeo.com/120867382) | 作者注明 iPhone 6 拍摄 240 fps。3 段为 179、246、297 帧，均为 30 fps。可见跳崖入粉雪，未见完整后空翻。 |
| [Noah Higgins，Roundtop](https://vimeo.com/244416410) | 作者明确 RED Scarlet-W，4K 120 fps。4 个研究片段均为 23.98 fps，涉及滑道具和跳台，未见后空翻。 |
| [Chris Morgan，Park City](https://vimeo.com/118973888) | 作者称测试 120 fps 拍摄。195 帧、29.97 fps，放大可见双板交叉及两根雪杖。 |
| [Craig Gordon，Mammoth](https://vimeo.com/63544629) | Sony FS700 实拍 1080p、240 fps 后又用 Twixtor 减速。抽查 282、607 帧两段，见腾空抓板，未确认完整后空翻。 |

上列链接指向作者资料和研究数据集。[论文第 3.3 节](https://arxiv.org/html/2604.21931v1#S3.SS3)说明速度为模型估算，自动标签可能误判转向。研究样本不能代替相机原件或商业授权。未获取原作者音轨，也未将研究样本加入项目或转发。

### 其他新来源

- [布里斯托大学 BVI-HFR 采集说明](https://data.bris.ac.uk/datasets/k8bfn0qsj9fs1rwnc2x75z6t7/BVI-HFR/README.txt)明确 22 段各 10 秒的 120 Hz 原序列，另有降帧版。已下载并查看[全部 22 张官方预览](https://data.bris.ac.uk/datasets/k8bfn0qsj9fs1rwnc2x75z6t7/BVI-HFR/Preview/)，均未见雪地动作。
- [2026 冬奥单板 U 池评分分析](https://github.com/thekatiefox/snowboarding-halfpipe-analysis/tree/master/data/raw)和 [2002–2014 冬奥 U 池统计项目](https://github.com/IzzyL3333/ubc-olympics-snowboarding-halfpipe)发布统计表和分析，仓库文件清单不含试跳视频。
- [Zenodo 双周关键词](https://zenodo.org/api/records?q=%22double%20wildcat%22)与 [Double backflip](https://zenodo.org/api/records?q=%22double%20backflip%22) 查询均为零条，仅代表这次精确词检索。

本目录的 tasks.json、poses.txt、sha256.txt 和 scan.log 分别保留样本清单、帧数、哈希及轨道核验。strip0.jpg 至 strip2.jpg 为本地抽查表，hfr.jpg 是 22 张官方预览的本地缩略图汇总。

### 有明确双周动作记录的新来源

| 来源 | 核查结果 |
| --- | --- |
| [Whitelines 新西兰训练营报道](https://whitelines.com/snowboard-culture/videos/wltv/aimee-fuller-lands-double-backflip-down-under.html) | 编辑明确记录雪地跳台直体后翻两周，平稳落地且手未触雪。文中的 [Mpora 链接](https://mpora.com/videos/AAd9adjhudij)现指向 Active Traveller 首页，未能取得原片或拍摄设置。 |
| [Whitelines 2013 年蒂涅比赛报道](https://whitelines.com/snowboard-culture/snowboard-events/x-games-2013-tignes-aimee-fuller-lands-1st-double-backflip-in-competition.html) | 记录滑手在第三轮完成双周并滑出。未找到该镜头的可下载原片或采集参数。 |
| [The Senders 的 Double Wildcat](https://vimeo.com/63979984) 和 [Breckenridge 的 Double Wildcat](https://vimeo.com/87230456) | 两个 Vimeo 作品页均明确说明双周动作，下载开关均关闭。第一条另有[报道](https://whitelines.com/archive/news/6th-female-to-pull-off-a-double-backflip-christy-prior.html)。[雪校资料页](https://www.thesenders.co/helpful-tips-and-videos)未见原片或机位记录。另一个[比赛尝试](https://vimeo.com/27677129)也关闭下载。 |
| [Getty 双周 1631658203](https://www.gettyimages.com/detail/video/double-backflip-to-front-flip-scorpion-guy-riding-a-news-footage/1631658203) 与 [Depositphotos 32115383](https://depositphotos.com/video/snowboarder-jumps-double-rodeo-32115383.html) | 前者说明滑手面部着地，须购买授权。后者是带转体的双周 Rodeo，下载需开户。两者均无该镜头高速采集证明。 |

### 商业素材和运动相机

- [Skyward Kick 的 Storyblocks 片段](https://www.storyblocks.com/video/stock/extreme-sports-ski-hill-snowboarding-backflip-ramped-slwo-347754675)为变速后空翻，HD MOV 交付帧率 23.98 fps，下载需注册。[制作方官网](https://www.skywardkick.com/stock-video)列有直接授权渠道，未公布该次实拍参数。
- [VideoHive 抓板后空翻](https://videohive.net/item/snowboarder-doing-a-backflip-with-a-grab-over-a-jump-in-the-backcountry/53334857)列 1080p、24 fps，[雪场大跳台](https://videohive.net/item/snowboarder-does-a-big-air-backflip-off-jump-into-white-snowy-winter-background-at-ski-resort/29222631)列 4K、29.97 fps。[Getty 粉雪后空翻](https://www.gettyimages.com/detail/video/snowboarder-doing-back-flip-on-powder-snow-stock-footage/1044912288)注明成功落地，4K、24 fps。均为付费素材，未核实拍摄帧率。
- [DJI Osmo Action 6](https://www.dji.com/osmo-action-6/specs) 和 [Insta360 Ace Pro 2](https://www.insta360.com/product/insta360-ace-pro2) 支持 1080p、240 fps。[GoPro HERO13 Black](https://gopro.com/en/us/shop/cameras/buy/hero13black/CHDHX-131-master.html) 支持 720p、400 fps 短时拍摄。查阅 [DJI 教程](https://www.dji.com/osmo-action-6/video)、[下载页](https://www.dji.com/osmo-action-6/downloads)和 [Insta360 下载页](https://www.insta360.com/download/insta360-ace-pro2)，未见与单板后空翻对应的原片及设置。

## 2.8 版新增核查

| 来源 | 核查结果 |
| --- | --- |
| 雪校 [Laid-Out](https://snowboardaddiction.com/blogs/training-education/how-to-laid-out-backflip)、[Barrel Roll](https://snowboardaddiction.com/blogs/training-education/how-to-barrel-roll-backflip) 与 [PUSH Wildcat](https://pushdalimit.com/tutorial/wildcat/) | 前两篇未列拍摄帧率。PUSH 引用的 [Vimeo 视频](https://vimeo.com/180376703)关闭下载。 |
| Vimeo [Snowboard slow motion](https://vimeo.com/1563499)、[GoPro Hero 2](https://vimeo.com/55914639)、[Spring Break](https://vimeo.com/23785497)、[教学概览](https://vimeo.com/17999781)、[FS700](https://vimeo.com/52478548) | 五条均开放下载，无法同时核实目标动作和该镜头的拍摄帧率。[Backflip on Snowboard](https://vimeo.com/59356864)、[Trick Tips](https://vimeo.com/14023758)、[Backflip](https://vimeo.com/139193116) 和 [Snowboard Clash](https://vimeo.com/403335583) 均关闭下载。 |
| Flickr [Backflip](https://www.flickr.com/photos/lindsay_e/8628790172/meta/) 和 [backflip_bybrian](https://www.flickr.com/photos/eveofdiscovery/3147245512/meta/) | 均可下载，元数据页显示无 EXIF。另两条标注 240 fps 的视频 [23794409321](https://www.flickr.com/photos/roland/23794409321/meta/) 和 [23623079959](https://www.flickr.com/photos/roland/23623079959/meta/) 为越野双板滑雪。[Sunshine Mountain](https://www.flickr.com/photos/129573825@N07/16776338519/) 和 [IMG_5400](https://www.flickr.com/photos/misha-stack/13352813195/) 关闭下载。 |
| [REDS](https://seungjunnah.github.io/Datasets/reds.html) 和 [GOPRO_Large](https://seungjunnah.github.io/Datasets/gopro.html) | 前者提供 120 fps 原序列，后者[以 240 fps 拍摄](https://arxiv.org/pdf/1612.02177)。从 [270 段 REDS](https://huggingface.co/datasets/snah/REDS/tree/main) 与 [33 段 GOPRO_Large](https://huggingface.co/datasets/snah/GOPRO_Large/tree/main) 各取一张中间帧，303 张样图均未见雪地单板。抽样未覆盖全部帧。 |
| [X4K1000FPS](https://github.com/JihyongOh/XVFI#x4k1000fps) 和 [LIVE-YT-HFR 样图](https://live.ece.utexas.edu/research/LIVE_YT_HFR/LIVE_YT_HFR/screenshot_video_content.png) | 前者连续片段仅覆盖 32 或 64 毫秒，扩展测试只给稀疏帧。后者的 Flips 是草地翻转，[SnowMnt 的采集记录](https://media.xiph.org/video/derf/vqeg.its.bldrdoc.gov/HDTV/NTIA_source/HDTV_Readme.txt)列明 30 fps。 |
| [SloMo-44K](https://huggingface.co/datasets/james020619/SloMo-44K/tree/main/metadata) | 筛查 44,632 条记录，下载并查看 5 段无声视频。[第一段](https://huggingface.co/datasets/james020619/SloMo-44K/blob/main/videos/train/26/youtube_gwDxycokFHc_2161_3171_0_720_0_1280.mp4)可见双脚分离、手先触雪，[第二段](https://huggingface.co/datasets/james020619/SloMo-44K/blob/main/videos/train/34/youtube_kEJzXjpI3HA_179_616_0_720_0_1280.mp4)可见滑手倒栽进雪里，[第三段](https://huggingface.co/datasets/james020619/SloMo-44K/blob/main/videos/train/10/youtube_4yMX6PBjG7U_123_527_0_720_0_1280.mp4)未见完整落地。[37381950](https://vimeo.com/37381950) 和 [108754144](https://vimeo.com/108754144) 仅覆盖空中部分。[论文](https://arxiv.org/html/2604.21931v1#S3.SS3)说明速度由模型估计。 |
| [Park Sessions](https://vimeo.com/42092830) | 摄影师注明 Canon 7D 实拍 50 fps，后期转换为 2,000 fps。 |

<details>
<summary>往期核查记录</summary>

## 公开下载与素材目录

| 来源 | 核查结果 |
| --- | --- |
| Flickr [5140298510](https://www.flickr.com/photos/49512693@N03/5140298510/meta/) 和 [5683159444](https://www.flickr.com/photos/11828757@N00/5683159444/meta/) | 两个条目都允许下载，但元数据页均明确显示没有 EXIF，无法据此确认拍摄帧率。 |
| Flickr [8315451489](https://www.flickr.com/photos/matt_cicanese_photography/8315451489/) | 作者注明头戴 GoPro Hero3，以 720p、120 fps 拍摄，慢放至 30 fps。画面为蹦床后空翻，下载已关闭。 |
| Alex Moliski 在 Pexels 的 [31934986](https://www.pexels.com/video/exciting-snowboarding-trick-at-utah-resort-31934986/) | 1080p 文件共 345 帧，播放速率为 29.97 fps，未确认拍摄帧率。约第 2 秒，滑手的手套先于雪板触雪。 |
| Pexels [26268260](https://www.pexels.com/video/a-person-skiing-down-a-snowy-slope-26268260/) 和 [26268261](https://www.pexels.com/video/a-person-is-jumping-off-a-snow-covered-hill-26268261/) | 文件播放速率约为 119.88 fps，均为双板滑雪，未出现后空翻。 |
| [维基共享资源单板目录](https://commons.wikimedia.org/wiki/Category:Videos_of_snowboarding) | 核查时共 14 个文件。11 个有帧率记录，均为 25–50 fps，其余 3 个未确认。[大跳台决赛片段](https://commons.wikimedia.org/wiki/File:Red_Gerard_competes_in_the_Big_Air_snowboarding_finals_CNenR3ree4rRa_T0.webm)为 29.97 fps，缺少拍摄速率证明。 |
| BlackBoxGuild [Adobe Stock 569151699](https://stock.adobe.com/video/120-fps-of-snowboarder-effortlessly-doing-a-backflip-over-camera-looking-up/569151699) 与 [Magnific 1094887](https://www.magnific.com/premium-video/120-fps-snowboarder-effortlessly-doing-backflip-camera-looking-up_1094887) | 同一供稿者的付费素材，标题标注 120 fps，Adobe 目录列出 24 fps。[Adobe 免费库](https://stock.adobe.com/search/free?k=snowboard%20backflip)仅找到矢量剪影。另一个 [Magnific 条目](https://www.magnific.com/premium-video/amazing-snowboard-backflip-trick-big-air-snowboard-jump-with-beautiful-mountain-view_660576)列出 4K、25 fps。 |
| Getty Images [146229506](https://www.gettyimages.com/detail/video/snowboarding-backflip-stock-footage/146229506) 和 [1149255854](https://www.gettyimages.com/detail/video/snowboarding-backflip-stock-footage/1149255854) | 两条均标注以 1050 fps 拍摄，付费交付版本为 1080p、29.97 fps。[Footage.net](https://www.footage.net/Search/snowboard%20backflip)沿用 Getty 描述，未提供独立采集记录。 |
| [Whitelines 后空翻教学](https://whitelines.com/snowboarding-advice/trick-tips/kicker/slo-mo-trick-tips-backflip.html) | 编辑说明使用高速摄影机，未公布采集帧率或动作改编许可。 |
| [奥运多机位回放](https://www.cined.com/milano-cortina-2026-camera-technology-810-cameras-cinematic-live-workflow-ai-replays-and-fpv-drones-redefine-olympic-broadcasting/) 与 [Red Bull Natural Selection](https://www.wired.com/story/natural-selection-snowboarding-custom-drone/) | 前者能合成虚拟视角，后者使用无人机跟拍。未找到相应后空翻的原片和采集参数。[奥运档案授权](https://www.olympics.com/ioc/otab)需单独申请。 |

## 论文附件与公开数据集

| 来源 | 采集内容与限制 |
| --- | --- |
| [Bacik 等，2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7126256/) | 7 人完成 46 次单板后空翻（Wildcat），使用室内带轮板。10 台 Vicon 相机以 100 Hz 采集，另有 4 台同步彩色相机观察腾空前区域。未找到公开原片。论文采用 CC BY-NC-ND 3.0。 |
| [Matsumura 等，2021](https://arxiv.org/pdf/2112.10909) | Sony FDR-AX700 在雪地以 1080p、120 fps 拍摄不同试跳，未注明有后空翻。[论文源文件](https://arxiv.org/src/2112.10909)含 4 张静帧图和 9 份文档，未附视频。 |
| [日本运动科学研究，2026](https://doi.org/10.3389/fspor.2026.1793460) | 3 台 Sony RX0 II 以 120 fps 拍摄夏季跳台转体，运动员落在气垫上。未列出公开原片下载地址。 |
| [Gorges 等，2024](https://www.mdpi.com/1424-8220/24/21/6773) | 单台相机以 100 fps 记录 626 个 U 型池动作。201.03 Hz 是惯性传感器采样率。[论文代码仓库](https://github.com/LSX-UniWue/AirtimeDetection/tree/1cd3d78b2900e3a4669b967c636f28c18897ad84)没有原片。 |
| [Jiang 等，2025](https://www.mdpi.com/2076-3417/15/12/6618) | 3 台相机有线同步，以 50 fps 拍摄旱雪大跳台转体，运动员落在气垫上。数据需向作者申请。 |
| [Qlean 单板 U 型池视频集](https://huggingface.co/datasets/qleandataset/video-snowboard-halfpipe) | 2 位滑手，28 段 1080p 视频。未公布采集帧率、机位同步或后空翻动作清单。须人工审核，仅限学术研究，禁止商业使用。 |
| EPFL [Ski-Pose PTZ](https://www.epfl.ch/labs/cvlab/data/ski-pose/) 和 [Ski 2DPose](https://www.epfl.ch/labs/cvlab/data/ski-2dpose-dataset/) | 两套数据都记录高山双板滑雪。前者提供多机位大回转姿态标注，需提交研究申请。 |
| [Kaggle 单板比赛文件清单](https://www.kaggle.com/api/v1/datasets/list/bakunga/snowboarding-competition) | 唯一文件名标注 24 fps。相同编号的 [Pexels 4185209](https://www.pexels.com/video/people-skiing-at-the-mountain-4185209/) 是山坡航拍，列出 23.98 fps。另一套 [120 fps 动作数据](https://www.kaggle.com/datasets/sensui0731/skateboarding-trick-dataset-120fps)记录街头滑板。 |
| [UBC 与 Adobe 高速摄影数据](https://www.cs.ubc.ca/labs/imager/tr/2017/DeepVideoDeblurring/) 和 [UVG 4K 测试集](https://ultravideo.fi/dataset.html) | 抽查前者 93 个片段的开头缩略图，未见滑雪场景。后者列有 16 段 50 或 120 fps 样片，限非商业使用，场景说明未见单板后空翻。 |

</details>
