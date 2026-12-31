import { test, mockHost, mount } from 'orca/testing'
import * as panel from './panel.tsx'
import { defaults } from '../settings.mjs'

function check(value: unknown, message: string) {
  if (!value) throw new Error(message)
}

const before = {
  ...defaults,
  textColor: '#101010', secondaryTextColor: '#454545', surface: 0, autoTextContrast: true
}
const patch = {textColor: '#F8F6FF', secondaryTextColor: '#E3DDF0', surface: 62, leftFollowSurface: true, autoTextContrast: false,
  leftTextFollowPrimary: true, rightTextFollowPrimary: false, rightTextColor: '#161322', inputTextFollowPrimary: true}
const view = (settings: object) => ({settings, current: {title: '示例'}, defaults: before})
const result = {scheme: 'dark' as const, title: '示例', stamp: 'fixture', samples: 3, live: true, patch, before: 56, after: 100, leftBefore:42, leftAfter:100}
const library = {entries: [], titles: {}, total: 0}
const button = (text: string) => ({type: 'Button', text})

test('preview and cancel do not save; apply and undo survive reopening', async () => {
  let writes = 0
  let previews = 0
  let state: object = before
  const host = mockHost({requests: {
    library, read: () => view(state),
    recommend: ({scheme}: {scheme:string}) => {
      check(scheme === 'dark', 'wrong scheme')
      return result
    },
    previewRecommendation: data => {
      check(data.patch.textColor === patch.textColor, 'preview lost color')
      previews++
      return null
    },
    applyRecommendation: data => {
      check(data.stamp === 'fixture', 'lost revision')
      writes++
      state = {...before, ...data.patch}
      return {...view(state), undo: {stamp:'after', patch: {textColor: before.textColor}}}
    },
    undoRecommendation: ({stamp}: {stamp:string}) => {
      check(stamp === 'after', 'missing undo')
      writes++
      state = before
      return view(state)
    }
  }})
  let ui = await mount(panel, {host, theme:'dark'})
  await ui.press(button('按当前壁纸推荐'))
  check(ui.find({text: /#F8F6FF/}) && ui.find({text: /62\s*%/}), 'no preview ' + ui.findAll({type:'Text'}).map(e=>e.text).join(' / '))
  await ui.press(button('效果对比'))
  check(previews === 1 && !writes && ui.find(button('应用推荐')), 'preview wrote or dismissed proposal')
  await ui.press(button('取消'))
  check(!ui.find(button('应用推荐')) && !writes, 'cancel wrote settings')
  await ui.press(button('按当前壁纸推荐'))
  await ui.press(button('应用推荐'))
  check(writes === 1 && ui.find(button('撤销推荐')), 'apply failed')
  await ui.toggle({label:'界面分区玻璃'})
  check(ui.valueOf({label:'左栏底色跟随模块底色'}) && !ui.find({label:'左侧栏透明度（%）'}), 'link not active')
  await ui.toggle({label:'左栏底色跟随模块底色'})
  check(ui.find({label:'左侧栏透明度（%）'}), 'independent controls missing')
  await ui.toggle({label:'左栏底色跟随模块底色'})
  check(ui.find(button('应用设置'))?.disabled, 'stale draft')
  check(!ui.errors.length && !ui.warnings.length && !ui.refusals.length, 'invalid preview')
  ui = await mount(panel, {host, persisted: ui.persisted})
  await ui.press(button('撤销推荐'))
  check(writes === 2 && state === before && !ui.find(button('撤销推荐')), 'restore failed')
  check(!ui.errors.length && !ui.warnings.length, 'invalid undo')
})

test('switching theme invalidates preview and editing blocks conflicting writes', async () => {
  const ui = await mount(panel, {theme:'dark',host: mockHost({requests:{read:view(before),library,recommend:result}})})
  await ui.press(button('按当前壁纸推荐'))
  await ui.emit('theme', {colorScheme: 'light'})
  check(!ui.find(button('应用推荐')) && ui.find({text:/主题已切换/}), 'stale theme accepted')
  await ui.toggle({label:'文字与可读性'})
  await ui.type({label:'主要文字颜色'}, '#ABCDEF', {replace:true})
  check(ui.find(button('重新推荐'))?.disabled && !ui.find(button('应用推荐')), 'dirty draft allowed')
  check(!ui.errors.length && !ui.warnings.length, 'invalid draft')
})

test('analyzer failure is visible and retry is enabled', async () => {
  const host = mockHost({requests:{read:view(before),library,
    recommend: () => {throw new Error('测试取样失败')}
  }})
  const ui = await mount(panel, {host})
  await ui.press(button('按当前壁纸推荐'))
  check(ui.find({text:/测试取样失败/}) && !ui.find(button('按当前壁纸推荐'))?.disabled, 'no retry')
})
