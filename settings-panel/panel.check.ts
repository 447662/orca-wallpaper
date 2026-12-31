import {defineCheck} from 'orca/testing'
import {defaults} from '../settings.mjs'

const requests = {
  read: {settings: defaults, defaults, current: {title:'示例壁纸'}},
  library: {entries:[], total:0, titles:{}}
}
export default defineCheck({
  dark: {requests, theme:'dark'},
  light: {requests, theme:'light'}
})
