import { atom, read, set, update, plugin, env, Box, Button, Checkbox, Image, Separator, Collapsible, Input, Row,
  Select, Slider, Stack, Tab, Tabs, Text, Textarea } from 'orca'
import type { JsonValue } from 'orca'

type Colors = { stamp: string, patch: Record<string, string | boolean | number> }
type Suggestion = Colors & {
  scheme: 'dark' | 'light', title: string, live: boolean, samples: number, before: number, after: number
  leftBefore: number, leftAfter: number
}
type SavedColors = {settings: {followTextTheme?: boolean}, undo?: Colors}
declare module 'orca' {
  interface PluginRequests {
    library: {input: JsonValue, output: {entries: {id:string, title:string}[], total:number, titles:Record<string,string>}}
    libraryAction: {input: JsonValue, output: {settings?: object}}
    recommend: {input: {scheme: 'dark' | 'light'}, output: Suggestion}
    previewRecommendation: {input: Suggestion, output: null}
    applyRecommendation: {input: Suggestion & {previous: Colors | null}, output: SavedColors}
    undoRecommendation: {input: Colors, output: SavedColors}
  }
}

const expanded = atom({})
const draft = atom(null)
const original = atom(null)
const current = atom(null)
const defaults = atom(null)
const library = atom([])
const libraryPage = atom(0)
const libraryTotal = atom(0)
const titles = atom({})
const showHidden = atom(false)
const query = atom('')
const choice = atom('')
const rotationPage = atom(0)
const preset = atom('')
const message = atom('')
const busy = atom(false)
const recommendation = atom<Suggestion | null>(null)
const previousColors = atom<Colors | null>('wallpaper.previous-colors', null, { persist: 'plugin' })
const recommending = atom(false)
const recommendationNote = atom('')
let searchVersion = 0

const labels = (options) => options.map(([value, label]) => ({ value, label }))
const fit = labels([['cover','填充窗口'],['contain','完整显示'],['tile','平铺静态图']])
const position = labels([['center','居中'],['top','顶部'],['bottom','底部'],['left','左侧'],['right','右侧']])
const rotationMode = labels([['sequential','顺序'],['random','随机']])
const transition = labels([['cut','直接切换'],['fade','交叉淡化'],['push','推移'],['wipe','擦除'],['iris','光圈'],['zoom','缩放'],['bars','条带'],['random','随机过场']])
const rotationPageSize = 12

function edit(key, value) { update(draft, (state) => ({ ...state, [key]: value,
  ...(['textShadow','shadowStrength','shadowBlur','autoTextContrast'].includes(key) ? {followTextTheme:false} : {}) })) }
function view(data) {
  set(recommendation, null)
  set(recommendationNote, '')
  set(draft, data.settings)
  set(original, data.settings)
  set(current, data.current)
  set(defaults, data.defaults)
}
async function refresh() {
  try { view(await plugin.request('read')); set(message, '') }
  catch (error) { set(message, error.message) }
}
async function search(value) {
  set(query, value)
  set(libraryPage, 0)
  const version = ++searchVersion
  try {
    const filters = read(draft)
    const result = await plugin.request('library', { query: value, page: read(libraryPage), hidden: read(showHidden),
      ...(filters ? { filters: { typeFilter: filters.typeFilter, ratingFilter: filters.ratingFilter, orientation: filters.orientation } } : {}) })
    if (version === searchVersion) { set(library, result.entries); set(libraryTotal, result.total); set(titles, result.titles) }
  } catch (error) { if (version === searchVersion) set(message, error.message) }
}
async function libraryMove(offset) {
  const page = Math.max(0, read(libraryPage) + offset)
  if (page * 20 >= read(libraryTotal)) return
  set(libraryPage, page)
  try {
    const filters = read(draft)
    const result = await plugin.request('library', { query: read(query), page, hidden: read(showHidden),
      ...(filters ? { filters: { typeFilter: filters.typeFilter, ratingFilter: filters.ratingFilter, orientation: filters.orientation } } : {}) })
    set(library, result.entries); set(libraryTotal, result.total); set(titles, result.titles)
  } catch (error) { set(message, error.message) }
}
function updateGroup(key, value) {
  update(draft, (state) => ({ ...state, [key]: value,
    rotationGroups: state.rotationGroups.map((group) => group.id === state.activeGroupId ? { ...group,
      rotationIds: key === 'rotationIds' ? value : group.rotationIds,
      interval: key === 'interval' ? value : group.interval,
      order: key === 'shuffle' ? (value ? 'random' : 'sequential') : group.order } : group) }))
}
function activateGroup(id) {
  update(draft, (state) => {
    const group = state.rotationGroups.find((entry) => entry.id === id)
    return { ...state, activeGroupId: id, rotationIds: group?.rotationIds || [], interval: group?.interval || 5,
      shuffle: group?.order === 'random', rotation: Boolean(group?.rotationIds.length), advance: Date.now() }
  })
}
function toggleFilter(field, value, checked) {
  const state = read(draft)
  const next = { ...state, [field]: checked ? [...state[field], value] : state[field].filter((item) => item !== value) }
  set(draft, next)
  void search(read(query))
}
async function libraryAction(id, action) {
  set(busy, true)
  try {
    const result = await plugin.request('libraryAction', { id, action })
    if (result?.settings) view(result)
    await search(read(query))
    set(message, action === 'select' ? '壁纸已应用到 Orca。' : action === 'hide' ? '壁纸已隐藏。' : '壁纸已恢复。')
  } catch (error) { set(message, error.message) }
  finally { set(busy, false) }
}
async function save(next = read(draft)) {
  if (!next.followTextTheme && (['browserTextColor','emulatorTextColor','terminalTextColor'].some(k => next[k] && !/^#[0-9a-f]{6}$/i.test(next[k])) || ['textColor','secondaryTextColor','leftTextColor','rightTextColor','inputTextColor','iconColor','shadowColor'].some(k => !next[k.replace('Color','FollowPrimary')] && !/^#[0-9a-f]{6}$/i.test(next[k])))) {
    set(message, '请输入六位颜色，例如 #FFFFFF。分区颜色可留空。')
    return
  }
  set(busy, true)
  try {
    view(await plugin.request('save', next))
    set(message, '已保存。文字颜色自动更新。更改图标、阴影或恢复原生配色后，请完全退出 Orca，重新应用样式补丁再打开。')
  } catch (error) { set(message, error.message) }
  finally { set(busy, false) }
}
export function setup() { void refresh(); void search('') }

async function recommend() {
  if (read(busy)) return
  set(busy, true)
  set(recommending, true)
  set(recommendationNote, '')
  set(recommendation, null)
  try {
    const result = await plugin.request('recommend', { scheme: env.theme.colorScheme }, { timeoutMs: 12000 })
    set(recommendation, result)
  } catch (error) { set(recommendationNote, error.message) }
  finally { set(busy, false); set(recommending, false) }
}

async function changeColors(undo) {
  if (read(busy) || JSON.stringify(read(draft)) !== JSON.stringify(read(original))) return
  const data = read(recommendation), previous = read(previousColors)
  if (undo ? !previous : (!data || data.scheme !== env.theme.colorScheme)) return
  set(busy, true)
  const native = read(draft).followTextTheme
  try {
    const saved = undo ? await plugin.request('undoRecommendation', previous)
      : await plugin.request('applyRecommendation', { ...data, previous })
    view(saved)
    if (undo || saved.undo) set(previousColors, undo ? null : saved.undo)
    set(message, '')
    const status = undo ? '已撤销推荐，恢复之前的配色。' : '已应用推荐配置。换壁纸后可重新推荐。'
    set(recommendationNote, status + (native !== saved.settings.followTextTheme ?
      '切换原生文字后需退出 Orca 并重新应用样式补丁。' : ''))
  } catch (error) {
    set(recommendation, null)
    set(recommendationNote, error.message)
  } finally { set(busy, false) }
}

async function compareColors() {
  const data = read(recommendation)
  if (read(busy) || !data || data.scheme !== env.theme.colorScheme) return
  set(busy, true)
  set(recommendationNote, '')
  try { await plugin.request('previewRecommendation', data, {timeoutMs:120000}) }
  catch (error) { set(recommendationNote, error.message) }
  finally { set(busy, false) }
}

function Recommendation({ state, changed }) {
  const result = read(recommendation), patch = result?.patch, previous = read(previousColors)
  const stale = result && result.scheme !== env.theme.colorScheme
  const same = patch && Object.keys(patch).every(k => state[k] === patch[k])
  const locked = changed || read(busy) || Boolean(read(choosing))
  const ink = key => patch[key + 'FollowPrimary'] ? '随正文' : patch[key + 'Color']
  return <Box gap="sm" padding="sm" border radius="md" background="card">
    <Row gap="sm" justify="between" wrap>
      <Button icon="lightbulb" variant="outline" disabled={locked} onPress={() => void recommend()}>
        {read(recommending) ? '正在分析壁纸…' : result ? '重新推荐' : '按当前壁纸推荐'}
      </Button>
      {previous && !result ? <Button size="sm" variant="ghost" disabled={locked}
        onPress={() => void changeColors(true)}>撤销推荐</Button> : null}
    </Row>
    {changed ? <Text size="sm">有未应用的修改。请先应用设置，或刷新状态放弃修改。</Text>
      : stale ? <Text size="sm">主题已切换，请重新推荐。</Text>
      : result ? <Stack gap="sm">
          <Text weight="medium">{result.title} · {result.scheme === 'dark' ? '深色' : '浅色'}主题 · {result.live ? '实时 ' + result.samples + ' 帧' : '静态帧'}</Text>
          <Text>正文 {patch.textColor}　辅助 {patch.secondaryTextColor}</Text>
          <Text>聊天区、左栏及项目名称行底色 {patch.surface}%</Text>
          <Text size="sm">输入框 {ink('inputText')}</Text>
          <Text size="sm">左栏 {ink('leftText')}　右栏 {ink('rightText')}</Text>
          <Text size="sm">文字对比度达到 4.5 的采样点占比（估算）</Text>
          <Text size="sm">聊天区 {result.before}% → {result.after}%　左栏 {result.leftBefore}% → {result.leftAfter}%</Text>
          {state.autoTextContrast || state.followTextTheme ? <Text size="sm">应用后将改用固定配色，关闭原生或自动明暗。</Text> : null}
          {read(recommendationNote) ? <Text size="sm">{read(recommendationNote)}</Text> : null}
          <Row gap="sm" wrap>
            <Button variant="outline" disabled={locked} onPress={() => void compareColors()}>效果对比</Button>
            <Button disabled={locked || same} onPress={() => void changeColors(false)}>{same ? '已是推荐配置' : '应用推荐'}</Button>
            <Button variant="ghost" disabled={read(busy)} onPress={() => { set(recommendation, null); set(recommendationNote, '') }}>取消</Button>
          </Row>
        </Stack>
      : <Text size="sm">{read(recommendationNote) || (read(recommending) ? '正在本机取样，不会修改设置。' : '预览文字颜色和模块底色，确认后再应用。')}</Text>}
  </Box>
}

const choosing = atom('')
function ColorField({label,value,placeholder = '',onChange}) {
  async function pick() {
    if(read(choosing)) return
    set(choosing,label)
    try {
      const color = await plugin.request('pickColor', {color:value || placeholder || '#FFFFFF'}, {timeoutMs:120000})
      if(color) onChange(color)
    } catch(error) {set(message,error.message)}
    finally {set(choosing,'')}
  }
  return <Row align="end" gap="sm">
    <Input label={label} value={value} placeholder={placeholder} onChange={onChange} />
    <Button size="sm" variant="outline" tooltip={label+' · 调色板或图片取色'} disabled={Boolean(read(choosing)) || read(busy)} onPress={() => void pick()}>{read(choosing)===label?'取色中':'选色'}</Button>
  </Row>
}
function SliderField({ state, field, label, min = 0, max = 100 }) {
  return <Slider label={label} value={state[field]} min={min} max={max} showValue onChange={(value) => edit(field, value)} />
}
function Toggle({ state, field, label, description = undefined }) {
  return <Checkbox label={label} description={description} checked={state[field]} onChange={(value) => edit(field, value)} />
}
function Section({ title, children }) {
  const open = Boolean(read(expanded)[title])
  return <Collapsible title={title} open={open}
    onChange={(next) => update(expanded, (prev) => ({ ...prev, [title]: next }))}>
    <Box padding="sm" gap="md">{children}</Box>
  </Collapsible>
}

export default function Panel() {
  const s = read(draft), item = read(current), entries = read(library), selected = read(choice)
  if (!s) return <Box padding="md"><Text>{read(message) || '正在读取壁纸设置'}</Text></Box>
  const changed = JSON.stringify(s) !== JSON.stringify(read(original))
  const mode = s.customPath ? 'custom' : s.rotation ? 'rotation' : s.follow ? 'desktop' : 'fixed'
  const title = (id) => read(titles)[id] || entries.find((entry) => entry.id === id)?.title || `工坊 ${id}`
  const activeGroup = s.rotationGroups.find((group) => group.id === s.activeGroupId)
  const pageCount = Math.ceil(s.rotationIds.length / rotationPageSize)
  const page = Math.min(read(rotationPage), Math.max(0, pageCount - 1))
  const pageIds = s.rotationIds.slice(page * rotationPageSize, (page + 1) * rotationPageSize)
  return (
    <Box padding="sm" gap="md">
      <Section title="当前壁纸">
        <Text>{item?.title || '尚无壁纸'}</Text>
        {item?.sourceSize ? <Text muted size="sm">{item.origin} · {item.sourceSize.width} × {item.sourceSize.height}</Text> : null}
        {item?.fallback ? <Text muted size="sm">当前项目只有低清素材，正在显示高清备用壁纸。</Text> : null}
      </Section>
      <Tabs label="壁纸设置类别" defaultValue="appearance">
        <Tab value="library" label="壁纸库">
          <Stack gap="md">
            <Section title="壁纸来源">
              <Select label="播放来源" value={mode} options={labels([['desktop','跟随 Windows 桌面'],['fixed','固定一张壁纸'],['rotation','仅在 Orca 内轮换'],['custom','自定义本地文件']])}
                onChange={(value) => update(draft, (state) => ({ ...state, follow: value === 'desktop', rotation: value === 'rotation', customPath: '' }))} />
              <Input label="查找本地壁纸" value={read(query)} placeholder="标题或工坊编号" onChange={(value) => void search(value)} />
              <Checkbox label="仅显示隐藏的壁纸" checked={read(showHidden)} onChange={(checked) => { set(showHidden, checked); void search(read(query)) }} />
              <Row gap="sm" wrap>{[['video','视频'], ['scene','场景'], ['web','网页'], ['image','图片']].map(([value, label]) =>
                <Checkbox key={value} label={label} checked={s.typeFilter.includes(value)} onChange={(checked) => toggleFilter('typeFilter', value, checked)} />)}</Row>
              <Row gap="sm" wrap>{[['everyone','全年龄'], ['pg13','PG13'], ['mature','成人'], ['unrated','未分级']].map(([value, label]) =>
                <Checkbox key={value} label={label} checked={s.ratingFilter.includes(value)} onChange={(checked) => toggleFilter('ratingFilter', value, checked)} />)}</Row>
              <Select label="画面方向" value={s.orientation} options={labels([['all','全部'],['landscape','横向'],['portrait','纵向']])}
                onChange={(value) => { edit('orientation', value); void search(read(query)) }} />
              {entries.length ? <Select label="本地壁纸" value={selected || 'none'} options={[{ value: 'none', label: '选择壁纸' }, ...entries.map((entry) => ({ value: entry.id, label: `${entry.title} · ${entry.type}` }))]}
                onChange={(value) => set(choice, value === 'none' ? '' : value)} /> : <Text muted>没有匹配的壁纸。</Text>}
              {entries.map((entry) => <Box key={entry.id} padding="sm" radius="md" border background="card" gap="sm">
                <Row justify="start" gap="sm">
                  {entry.preview ? <Image src={entry.preview} alt="" size="sm" fit="cover" rounded /> : null}
                  <Stack gap="xs"><Text>{entry.title}</Text><Text muted size="sm">{entry.type} · {entry.id}</Text></Stack>
                </Row>
                <Row justify="end" gap="sm">
                  <Button variant="ghost" onPress={() => set(choice, entry.id)}>选择</Button>
                  <Button variant="outline" disabled={read(busy)} onPress={() => void libraryAction(entry.id, 'select')}>直接应用</Button>
                </Row>
              </Box>)}
              <Row justify="between"><Button variant="ghost" disabled={read(libraryPage) === 0} onPress={() => void libraryMove(-1)}>上一页</Button>
                <Text muted size="sm">本地找到 {read(libraryTotal)} 项 · 第 {read(libraryPage) + 1}/{Math.max(1, Math.ceil(read(libraryTotal) / 20))} 页</Text>
                <Button variant="ghost" disabled={(read(libraryPage) + 1) * 20 >= read(libraryTotal)} onPress={() => void libraryMove(1)}>下一页</Button></Row>
              <Button disabled={!selected} onPress={() => update(draft, (state) => ({ ...state, libraryId: selected, customPath: '', follow: false, rotation: false }))}>设为固定壁纸</Button>
              <Button variant="outline" disabled={!selected || s.rotationIds.includes(selected)} onPress={() => updateGroup('rotationIds', [...s.rotationIds, selected])}>加入轮换</Button>
              <Button variant="ghost" disabled={!selected || read(busy)} onPress={() => void libraryAction(selected, read(showHidden) ? 'restore' : 'hide')}>{read(showHidden) ? '恢复所选壁纸' : '隐藏所选壁纸'}</Button>
              <Input label="本地自定义壁纸路径" value={s.customPath} placeholder="本机图片或视频的绝对路径" onChange={(value) => edit('customPath', value)} />
              <Button disabled={!s.customPath} onPress={() => update(draft, (state) => ({ ...state, follow: false,
                rotation: false, libraryId: '', customPath: state.customPath }))}>使用自定义壁纸</Button>
              {s.libraryId && !s.follow && !s.rotation ? <Text muted size="sm">固定壁纸：{title(s.libraryId)}</Text> : null}
            </Section>
            <Section title="Orca 轮换列表">
              {s.rotationGroups.length ? <Select label="播放列表" value={s.activeGroupId || 'none'}
                options={[{ value: 'none', label: '未选择播放列表' }, ...s.rotationGroups.map((group) => ({ value: group.id, label: group.name }))]}
                onChange={activateGroup} /> : <Text muted>创建播放列表后管理多个轮播方案。</Text>}
              <Button variant="outline" onPress={() => {
                const id = `orca-${Date.now()}`
                update(draft, (state) => ({ ...state, rotationGroups: [...state.rotationGroups,
                  { id, name: `播放列表 ${state.rotationGroups.length + 1}`, interval: 5, order: 'sequential', rotationIds: [] }],
                  activeGroupId: id, rotationIds: [], interval: 5, shuffle: false, rotation: true, advance: Date.now() }))
              }}>新建播放列表</Button>
              {activeGroup ? <Input label="播放列表名称" value={activeGroup.name} onChange={(name) => edit('rotationGroups',
                s.rotationGroups.map((group) => group.id === activeGroup.id ? { ...group, name } : group))} /> : null}
              {activeGroup ? <Button variant="ghost" onPress={() => {
                const remaining = s.rotationGroups.filter((group) => group.id !== activeGroup.id)
                update(draft, (state) => ({ ...state, rotationGroups: remaining, activeGroupId: remaining[0]?.id || '',
                  rotationIds: remaining[0]?.rotationIds || [], interval: remaining[0]?.interval || 5,
                  shuffle: remaining[0]?.order === 'random', rotation: Boolean(remaining[0]?.rotationIds.length), advance: Date.now() }))
              }}>移除播放列表</Button> : null}
              {activeGroup ? <Select label="切换顺序" value={activeGroup.order} options={rotationMode}
                onChange={(value) => updateGroup('shuffle', value === 'random')} /> : null}
              {pageIds.length ? pageIds.map((id) => <Row key={id} justify="between"><Text>{title(id)}</Text><Button variant="ghost" onPress={() => updateGroup('rotationIds', s.rotationIds.filter((entry) => entry !== id))}>移出</Button></Row>)
                : <Text muted>从本地壁纸库添加作品。</Text>}
              {pageCount > 1 ? <Row justify="between">
                <Button variant="ghost" disabled={page === 0} onPress={() => set(rotationPage, page - 1)}>上一页</Button>
                <Text muted size="sm">{page + 1}/{pageCount} 页 · {s.rotationIds.length} 张</Text>
                <Button variant="ghost" disabled={page + 1 === pageCount} onPress={() => set(rotationPage, page + 1)}>下一页</Button>
              </Row> : null}
              <Slider label="轮换间隔（分钟）" value={activeGroup?.interval || s.interval} min={1} max={1440} showValue onChange={(value) => updateGroup('interval', value)} />
              <Button variant="outline" disabled={mode !== 'rotation' || !s.rotationIds.length || read(busy)} onPress={() => void save({ ...s, advance: Date.now() })}>下一张</Button>
              <Select label="切换过场" value={s.transition} options={transition} onChange={(value) => edit('transition', value)} />
              <Select label="过场速度" value={s.transitionSpeed} options={labels([['fast','快'],['normal','标准'],['slow','慢']])}
                onChange={(value) => edit('transitionSpeed', value)} />
            </Section>
          </Stack>
        </Tab>
        <Tab value="appearance" label="外观">
          <Stack gap="md">
            <Recommendation state={s} changed={changed} />
            <Section title="文字与可读性">
              <Text muted size="sm">点「选色」使用调色板或图片取色。分区留空时使用主要文字颜色。</Text>
              <ColorField label="主要文字颜色" value={s.textColor} onChange={(value) => update(draft, (x) => ({ ...x, followTextTheme: false, textColor: value, autoTextContrast: false }))} />
              <ColorField label="辅助文字颜色" value={s.secondaryTextColor} onChange={(value) => update(draft, (x) => ({ ...x, followTextTheme: false, secondaryTextColor: value, autoTextContrast: false }))} />
              <ColorField label="左侧栏文字颜色" placeholder={s.textColor} value={s.leftTextFollowPrimary ? '' : s.leftTextColor} onChange={(value) => update(draft, (x) => ({ ...x, followTextTheme: false, leftTextColor: value, leftTextFollowPrimary: !value }))} />
              <ColorField label="右侧栏文字颜色" placeholder={s.textColor} value={s.rightTextFollowPrimary ? '' : s.rightTextColor} onChange={(value) => update(draft, (x) => ({ ...x, followTextTheme: false, rightTextColor: value, rightTextFollowPrimary: !value }))} />
              <ColorField label="输入框文字颜色" placeholder={s.textColor} value={s.inputTextFollowPrimary ? '' : s.inputTextColor} onChange={(value) => update(draft, (x) => ({ ...x, followTextTheme: false, inputTextColor: value, inputTextFollowPrimary: !value }))} />
              <ColorField label="图标颜色" placeholder={s.textColor} value={s.iconFollowPrimary ? '' : s.iconColor} onChange={(value) => update(draft, (x) => ({ ...x, followTextTheme: false, iconColor: value, iconFollowPrimary: !value }))} />
            </Section>
            <Section title="文字阴影与自动明暗">
              <Toggle state={s} field="textShadow" label="文字阴影" />
              <ColorField label="阴影颜色" value={s.shadowColor} onChange={(value) => update(draft, (x) => ({ ...x, followTextTheme: false, shadowColor: value, textShadow: true }))} />
              <SliderField state={s} field="shadowStrength" label="阴影强度（%）" />
              <SliderField state={s} field="shadowBlur" label="阴影模糊半径（像素）" max={20} />
              <Toggle state={s} field="autoTextContrast" label="根据壁纸明暗自动调整文字颜色" description="换图时取样，自动选择深色或浅色正文和辅助文字。独立分区颜色保留。" />
              <Button variant="ghost" disabled={read(busy)} onPress={() => void save({ ...read(original), followTextTheme: true, browserTextColor: '', emulatorTextColor: '', terminalTextColor: '', autoTextContrast: false, textShadow: false, leftTextFollowPrimary: true, rightTextFollowPrimary: true, inputTextFollowPrimary: true, iconFollowPrimary: true })}>恢复 Orca 原生文字颜色</Button>
              <Text muted size="sm">{s.followTextTheme ? '当前使用原生文字。编辑颜色即可重新自定义。' : '文字颜色点击应用后更新。图标、阴影和原生配色需退出后重新应用样式补丁。'}</Text>
            </Section>
            <Section title="画面和磨砂玻璃">
              <SliderField state={s} field="wallpaper" label="壁纸强度（%）" />
              <SliderField state={s} field="surface" label="模块底色（%）" />
              <SliderField state={s} field="card" label="磨砂卡片底色（%）" />
              <SliderField state={s} field="glassBlur" label="玻璃模糊（像素）" min={0} max={60} />
              <Slider label="边框强度（%）" value={Math.round(s.glassBorder * 100)} min={0} max={100} showValue onChange={(value) => edit('glassBorder', value / 100)} />
              <Slider label="壁纸暗幕" value={Math.round(s.scrim * 100)} min={0} max={100} showValue onChange={(value) => edit('scrim', value / 100)} />
              <ColorField label="玻璃色彩" value={s.glassTint} onChange={(value) => edit('glassTint', value)} />
              <Select label="画面适配" options={fit} value={s.fit} onChange={(value) => edit('fit', value)} />
              <Select label="画面位置" options={position} value={s.position} onChange={(value) => edit('position', value)} />
            </Section>
            <Section title="终端">
              <ColorField label="终端文字颜色（留空跟随主要文字）" placeholder={s.textColor} value={s.terminalTextColor || ''} onChange={(value) => update(draft, (x) => ({ ...x, followTextTheme: false, terminalTextColor: value }))} />
              <Slider label="终端背景透明度（%）" value={100 - (s.terminalAlpha ?? 0)} min={0} max={100} showValue onChange={(value) => edit('terminalAlpha', 100 - value)} />
              <Slider label="终端背景模糊（像素）" value={s.terminalBlur ?? 0} min={0} max={60} showValue onChange={(value) => edit('terminalBlur', value)} />
              <Button variant="outline" onPress={() => update(draft, (state) => ({ ...state, terminalAlpha: 0, terminalBlur: 0 }))}>终端完全透明</Button>
              <Text muted size="sm">点击应用设置后生效。仅调节终端背景，保留文字和光标。</Text>
            </Section>
            <Section title="浏览器">
              <ColorField label="浏览器文字颜色（留空跟随主要文字）" placeholder={s.textColor} value={s.browserTextColor || ''} onChange={(value) => update(draft, (x) => ({ ...x, followTextTheme: false, browserTextColor: value }))} />
              <Slider label="浏览器背景透明度（%）" value={100 - (s.browserAlpha ?? 0)} min={0} max={100} showValue onChange={(value) => edit('browserAlpha', 100 - value)} />
              <Slider label="浏览器背景模糊（像素）" value={s.browserBlur ?? 0} min={0} max={60} showValue onChange={(value) => edit('browserBlur', value)} />
              <Button variant="outline" onPress={() => update(draft, (state) => ({ ...state, browserAlpha: 0, browserBlur: 0 }))}>浏览器完全透明</Button>
              <Text muted size="sm">调节工具栏和新标签页背景，不改变网页内容。点击应用设置后生效。</Text>
            </Section>
            <Section title="手机模拟器">
              <ColorField label="手机模拟器文字颜色（留空跟随主要文字）" placeholder={s.textColor} value={s.emulatorTextColor || ''} onChange={(value) => update(draft, (x) => ({ ...x, followTextTheme: false, emulatorTextColor: value }))} />
              <Slider label="手机模拟器背景透明度（%）" value={100 - (s.emulatorAlpha ?? 0)} min={0} max={100} showValue onChange={(value) => edit('emulatorAlpha', 100 - value)} />
              <Slider label="手机模拟器背景模糊（像素）" value={s.emulatorBlur ?? 0} min={0} max={60} showValue onChange={(value) => edit('emulatorBlur', value)} />
              <Button variant="outline" onPress={() => update(draft, (state) => ({ ...state, emulatorAlpha: 0, emulatorBlur: 0 }))}>手机模拟器完全透明</Button>
              <Text muted size="sm">调节模拟器背景和未连接时的占位屏，不改变设备画面。点击应用设置后生效。</Text>
            </Section>
            <Section title="文件与图片预览">
              <Slider label="预览背景透明度（%）" value={100 - s.filePreviewAlpha} min={0} max={100} showValue onChange={(value) => edit('filePreviewAlpha', 100 - value)} />
              <SliderField state={s} field="filePreviewBlur" label="预览背景模糊（像素）" max={60} />
              <Button variant="outline" disabled={read(busy)} onPress={() => update(draft, (state) => ({
                ...state, filePreviewAlpha: 0, filePreviewBlur: 0
              }))}>恢复透明预览</Button>
              <Text muted size="sm">透明度 100% 且模糊为 0 时直接显示壁纸。点击应用设置后生效，不改变图片本身。</Text>
            </Section>
            <Section title="侧栏独立页面">
              <Text muted size="sm">分别调整从左侧打开的页面。插件搜索栏和卡片可在「插件市场」中单独调整。</Text>
              {[['automationPage','自动化'],['taskPage','任务'],['artifactPage','产物'],['pluginPage','插件'],['skillPage','技能']].map(([key,name]) => (
                <Stack key={key} gap="sm">
                  <Slider label={name+'页面透明度（%）'} value={100 - (s[key+'Alpha'] ?? 0)} min={0} max={100} showValue onChange={(value) => edit(key+'Alpha', 100-value)} />
                  <Slider label={name+'页面模糊（像素）'} value={s[key+'Blur'] ?? 0} min={0} max={60} showValue onChange={(value) => edit(key+'Blur', value)} />
                  <Button variant="outline" onPress={() => update(draft, (state) => ({ ...state, [key+'Alpha']: 0, [key+'Blur']: 0 }))}>{name+'页面完全透明'}</Button>
                </Stack>
              ))}
            </Section>
            <Section title="插件市场">
              <Slider label="搜索与分类栏透明度（%）" value={100 - (s.catalogBarAlpha ?? 0)} min={0} max={100} showValue onChange={(value) => edit('catalogBarAlpha', 100 - value)} />
              <Slider label="搜索与分类栏模糊（像素）" value={s.catalogBarBlur ?? 0} min={0} max={60} showValue onChange={(value) => edit('catalogBarBlur', value)} />
              <Slider label="插件卡片透明度（%）" value={100 - (s.catalogCardAlpha ?? 0)} min={0} max={100} showValue onChange={(value) => edit('catalogCardAlpha', 100 - value)} />
              <Slider label="插件卡片模糊（像素）" value={s.catalogCardBlur ?? 0} min={0} max={60} showValue onChange={(value) => edit('catalogCardBlur', value)} />
              <Button variant="outline" onPress={() => update(draft, (state) => ({ ...state, catalogBarAlpha: 0, catalogBarBlur: 0, catalogCardAlpha: 0, catalogCardBlur: 0 }))}>插件市场完全透明</Button>
            </Section>
            <Section title="设置页面与欢迎页">
              <Toggle state={s} field="glassSettingsCardsClear" label="设置卡片完全透明" />
              <Toggle state={s} field="glassSettingsWindowClear" label="设置窗口完全透明" />
              <Text muted size="sm">设置窗口完全透明时忽略设置页滑块。取消勾选后可单独调整。100% 透明且模糊为 0 时直接显示壁纸。</Text>
              <Slider label="设置页透明度（%）" value={100 - (s.settingsAlpha ?? 0)} min={0} max={100} showValue onChange={(value) => edit('settingsAlpha', 100 - value)} />
              <Slider label="设置页模糊（像素）" value={s.settingsBlur ?? 0} min={0} max={60} showValue onChange={(value) => edit('settingsBlur', value)} />
              <Slider label="欢迎页透明度（%）" value={100 - (s.landingAlpha ?? 0)} min={0} max={100} showValue onChange={(value) => edit('landingAlpha', 100 - value)} />
              <Slider label="欢迎页模糊（像素）" value={s.landingBlur ?? 0} min={0} max={60} showValue onChange={(value) => edit('landingBlur', value)} />
            </Section>
            <Section title="消息与按钮">
              <Slider label="已发送消息透明度（%）" value={100 - (s.bubbleAlpha ?? 18)} min={0} max={100} showValue onChange={(value) => edit('bubbleAlpha', 100 - value)} />
              <Slider label="已发送消息模糊（像素）" value={s.bubbleBlur ?? 3} min={0} max={60} showValue onChange={(value) => edit('bubbleBlur', value)} />
              <Slider label="项目加号透明度（%）" value={100 - (s.projectAlpha ?? 0)} min={0} max={100} showValue onChange={(value) => edit('projectAlpha', 100 - value)} />
              <Slider label="项目加号模糊（像素）" value={s.projectBlur ?? 0} min={0} max={60} showValue onChange={(value) => edit('projectBlur', value)} />
              <Slider label="右上角窗格按钮透明度（%）" value={100 - (s.paneAlpha ?? 0)} min={0} max={100} showValue onChange={(value) => edit('paneAlpha', 100 - value)} />
              <Slider label="右上角窗格按钮模糊（像素）" value={s.paneBlur ?? 0} min={0} max={60} showValue onChange={(value) => edit('paneBlur', value)} />
            </Section>
            <Section title="界面分区玻璃">
              <Toggle state={s} field="leftFollowSurface" label="左栏底色跟随模块底色"
                description="左栏和项目名称行与聊天区共用底色。在「画面和磨砂玻璃」调整模块底色，关闭后恢复原玻璃参数。" />
              {s.leftFollowSurface ? <Text size="sm">当前左栏底色 {s.surface}%</Text> : <Stack gap="sm">
                <SliderField state={s} field="sidebarAlpha" label="左侧栏透明度（%）" />
                <SliderField state={s} field="sidebarPanelAlpha" label="左侧栏内层面板透明度（%）" />
              </Stack>}
              <SliderField state={s} field="sidebarBlur" label="左侧栏模糊（像素）" min={0} max={60} />
              <SliderField state={s} field="rightSidebarAlpha" label="右侧栏透明度（%）" />
              <SliderField state={s} field="rightSidebarBlur" label="右侧栏模糊（像素）" min={0} max={60} />
              <SliderField state={s} field="titlebarAlpha" label="标签栏透明度（%）" />
              <SliderField state={s} field="titlebarBlur" label="标签栏模糊（像素）" min={0} max={60} />
              <SliderField state={s} field="hoverCardAlpha" label="悬浮卡片透明度（%）" />
              <SliderField state={s} field="hoverCardBlur" label="悬浮卡片模糊（像素）" min={0} max={60} />
            </Section>
            <Section title="强调色">
              <ColorField label="界面强调色" value={s.accent} onChange={(value) => edit('accent', value)} />
            </Section>
            <Section title="壁纸图像调整">
              <SliderField state={s} field="brightness" label="亮度（%）" min={50} max={150} />
              <SliderField state={s} field="contrast" label="对比度（%）" min={40} max={200} />
              <SliderField state={s} field="saturation" label="饱和度（%）" min={0} max={150} />
              <SliderField state={s} field="blur" label="壁纸模糊（像素）" min={0} max={12} />
            </Section>
          </Stack>
        </Tab>
        <Tab value="playback" label="播放">
          <Stack gap="md">
            <Section title="播放与性能">
              <Toggle state={s} field="motion" label="播放动态壁纸" description="关闭后保留静态画面。" />
              <Slider label="播放速度（%）" value={Math.round(s.playbackRate * 100)} min={50} max={200} showValue onChange={(value) => edit('playbackRate', value / 100)} />
              <Toggle state={s} field="flip" label="水平翻转" />
              <Text muted size="sm">视频和预览图保持壁纸文件的原始分辨率，处理时不缩小画面。</Text>
              <SliderField state={s} field="fps" label="视频帧率上限（0 为不限制）" min={0} max={60} />
              <SliderField state={s} field="clipSeconds" label="循环长度（秒，3600 为播放完整壁纸）" min={4} max={3600} />
              <Toggle state={s} field="thumbnailFallback" label="允许低清预览图" description="关闭时优先保留上一张高清壁纸。" />
            </Section>
            <Section title="自动暂停">
              <Toggle state={s} field="pauseOnHidden" label="最小化或隐藏时暂停" />
              <Toggle state={s} field="pauseOnBlur" label="切换到其他应用时暂停" />
              <Toggle state={s} field="startPaused" label="Orca 启动时暂停" />
            </Section>
          </Stack>
        </Tab>
        <Tab value="presets" label="预设">
          <Section title="导入与导出">
            <Textarea label="预设 JSON" rows={6} value={read(preset)} onChange={(value) => set(preset, value)} />
            <Button variant="outline" onPress={() => set(preset, JSON.stringify(s, null, 2))}>导出当前设置</Button>
            <Button variant="outline" onPress={() => {
              try {
                const parsed = JSON.parse(read(preset))
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('预设需要是 JSON 对象')
                set(draft, { ...read(defaults), ...parsed }); set(message, '预设已载入。点应用设置保存。')
              } catch (error) { set(message, error.message) }
            }}>载入预设</Button>
            <Button variant="outline" onPress={async () => {
              set(busy, true)
              try { view(await plugin.request('importDsh')); set(message, '已导入本机 DSH 的壁纸、轮播组、玻璃和播放设置。') }
              catch (error) { set(message, error.message) }
              finally { set(busy, false) }
            }}>从本机 DSH 导入设置</Button>
            <Button variant="ghost" onPress={() => set(draft, read(defaults))}>恢复默认值</Button>
          </Section>
        </Tab>
      </Tabs>
      <Separator />
      <Row gap="sm" wrap>
        <Button disabled={!changed || read(busy)} onPress={() => void save()}>应用设置</Button>
        <Button variant="ghost" disabled={read(busy)} onPress={() => void refresh()}>刷新状态</Button>
      </Row>
      {read(message) ? <Text muted size="sm">{read(message)}</Text> : null}
    </Box>
  )
}
