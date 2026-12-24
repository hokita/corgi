import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import { faArrowLeft } from '@fortawesome/free-solid-svg-icons/faArrowLeft'
import { faArrowRight } from '@fortawesome/free-solid-svg-icons/faArrowRight'
import { faArrowsRotate } from '@fortawesome/free-solid-svg-icons/faArrowsRotate'
import { faBackward } from '@fortawesome/free-solid-svg-icons/faBackward'
import { faBackwardStep } from '@fortawesome/free-solid-svg-icons/faBackwardStep'
import { faBars } from '@fortawesome/free-solid-svg-icons/faBars'
import { faBell } from '@fortawesome/free-solid-svg-icons/faBell'
import { faBellSlash } from '@fortawesome/free-solid-svg-icons/faBellSlash'
import { faCalendar } from '@fortawesome/free-solid-svg-icons/faCalendar'
import { faCalendarDay } from '@fortawesome/free-solid-svg-icons/faCalendarDay'
import { faCamera } from '@fortawesome/free-solid-svg-icons/faCamera'
import { faCartShopping } from '@fortawesome/free-solid-svg-icons/faCartShopping'
import { faCheck } from '@fortawesome/free-solid-svg-icons/faCheck'
import { faCircleExclamation } from '@fortawesome/free-solid-svg-icons/faCircleExclamation'
import { faCircleInfo } from '@fortawesome/free-solid-svg-icons/faCircleInfo'
import { faCircleQuestion } from '@fortawesome/free-solid-svg-icons/faCircleQuestion'
import { faCircleUser } from '@fortawesome/free-solid-svg-icons/faCircleUser'
import { faCreditCard } from '@fortawesome/free-solid-svg-icons/faCreditCard'
import { faDownload } from '@fortawesome/free-solid-svg-icons/faDownload'
import { faEllipsis } from '@fortawesome/free-solid-svg-icons/faEllipsis'
import { faEllipsisVertical } from '@fortawesome/free-solid-svg-icons/faEllipsisVertical'
import { faEnvelope } from '@fortawesome/free-solid-svg-icons/faEnvelope'
import { faEye } from '@fortawesome/free-solid-svg-icons/faEye'
import { faEyeSlash } from '@fortawesome/free-solid-svg-icons/faEyeSlash'
import { faFolder } from '@fortawesome/free-solid-svg-icons/faFolder'
import { faForward } from '@fortawesome/free-solid-svg-icons/faForward'
import { faForwardStep } from '@fortawesome/free-solid-svg-icons/faForwardStep'
import { faGear } from '@fortawesome/free-solid-svg-icons/faGear'
import { faHeart } from '@fortawesome/free-solid-svg-icons/faHeart'
import { faHeartCrack } from '@fortawesome/free-solid-svg-icons/faHeartCrack'
import { faHouse } from '@fortawesome/free-solid-svg-icons/faHouse'
import { faImage } from '@fortawesome/free-solid-svg-icons/faImage'
import { faLocationDot } from '@fortawesome/free-solid-svg-icons/faLocationDot'
import { faLock } from '@fortawesome/free-solid-svg-icons/faLock'
import { faLockOpen } from '@fortawesome/free-solid-svg-icons/faLockOpen'
import { faMagnifyingGlass } from '@fortawesome/free-solid-svg-icons/faMagnifyingGlass'
import { faMobileScreen } from '@fortawesome/free-solid-svg-icons/faMobileScreen'
import { faPaperPlane } from '@fortawesome/free-solid-svg-icons/faPaperPlane'
import { faPaperclip } from '@fortawesome/free-solid-svg-icons/faPaperclip'
import { faPause } from '@fortawesome/free-solid-svg-icons/faPause'
import { faPen } from '@fortawesome/free-solid-svg-icons/faPen'
import { faPhone } from '@fortawesome/free-solid-svg-icons/faPhone'
import { faPlay } from '@fortawesome/free-solid-svg-icons/faPlay'
import { faPlus } from '@fortawesome/free-solid-svg-icons/faPlus'
import { faPrint } from '@fortawesome/free-solid-svg-icons/faPrint'
import { faShareNodes } from '@fortawesome/free-solid-svg-icons/faShareNodes'
import { faStar } from '@fortawesome/free-solid-svg-icons/faStar'
import { faStarHalfStroke } from '@fortawesome/free-solid-svg-icons/faStarHalfStroke'
import { faStop } from '@fortawesome/free-solid-svg-icons/faStop'
import { faTrash } from '@fortawesome/free-solid-svg-icons/faTrash'
import { faTriangleExclamation } from '@fortawesome/free-solid-svg-icons/faTriangleExclamation'
import { faUpload } from '@fortawesome/free-solid-svg-icons/faUpload'
import { faUser } from '@fortawesome/free-solid-svg-icons/faUser'
import { faVolumeHigh } from '@fortawesome/free-solid-svg-icons/faVolumeHigh'
import { faVolumeLow } from '@fortawesome/free-solid-svg-icons/faVolumeLow'
import { faVolumeOff } from '@fortawesome/free-solid-svg-icons/faVolumeOff'
import { faVolumeXmark } from '@fortawesome/free-solid-svg-icons/faVolumeXmark'
import { faXmark } from '@fortawesome/free-solid-svg-icons/faXmark'

export const A2UI_ICONS: Record<string, IconDefinition> = {
  accountCircle: faCircleUser,
  add: faPlus,
  arrowBack: faArrowLeft,
  arrowForward: faArrowRight,
  attachFile: faPaperclip,
  calendarToday: faCalendarDay,
  call: faPhone,
  camera: faCamera,
  check: faCheck,
  close: faXmark,
  delete: faTrash,
  download: faDownload,
  edit: faPen,
  event: faCalendar,
  error: faCircleExclamation,
  fastForward: faForward,
  favorite: faHeart,
  favoriteOff: faHeartCrack,
  folder: faFolder,
  help: faCircleQuestion,
  home: faHouse,
  info: faCircleInfo,
  locationOn: faLocationDot,
  lock: faLock,
  lockOpen: faLockOpen,
  mail: faEnvelope,
  menu: faBars,
  moreVert: faEllipsisVertical,
  moreHoriz: faEllipsis,
  notificationsOff: faBellSlash,
  notifications: faBell,
  pause: faPause,
  payment: faCreditCard,
  person: faUser,
  phone: faMobileScreen,
  photo: faImage,
  play: faPlay,
  print: faPrint,
  refresh: faArrowsRotate,
  rewind: faBackward,
  search: faMagnifyingGlass,
  send: faPaperPlane,
  settings: faGear,
  share: faShareNodes,
  shoppingCart: faCartShopping,
  skipNext: faForwardStep,
  skipPrevious: faBackwardStep,
  star: faStar,
  starHalf: faStarHalfStroke,
  starOff: faStar,
  stop: faStop,
  upload: faUpload,
  visibility: faEye,
  visibilityOff: faEyeSlash,
  volumeDown: faVolumeLow,
  volumeMute: faVolumeXmark,
  volumeOff: faVolumeOff,
  volumeUp: faVolumeHigh,
  warning: faTriangleExclamation,
}

export const MUTED_A2UI_ICONS: ReadonlySet<string> = new Set(['starOff'])
