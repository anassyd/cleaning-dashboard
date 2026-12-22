import * as SecureStore from 'expo-secure-store';
import { DevSettings, I18nManager } from 'react-native';
import { create } from 'zustand';
import { logger } from '@/lib/logger';

/**
 * App language (English default, Arabic with RTL). A typed dictionary, no i18n dependency.
 * Server data (room names, staff names, checklist labels) is never translated.
 */
export type Language = 'en' | 'ar';

const LANGUAGE_KEY = 'cpm.language';
const LANGUAGES: readonly Language[] = ['en', 'ar'];

const en = {
  'common.appName': 'Cleaning Plan Manager',
  'common.back': 'Back',
  'common.close': 'Close',
  'common.cancel': 'Cancel',
  'common.tryAgain': 'Try again',
  'common.somethingWrong': 'Something went wrong',
  'common.dismiss': 'Dismiss',
  'common.unverifiedRoom': 'Unverified room',
  'common.syncNow': 'Sync Now',
  'common.syncNowLower': 'Sync now',
  'common.syncing': 'Syncing…',
  'common.floor': 'Floor {floor}',
  'common.roomPhoto': 'Room photo',
  'common.proofPhoto': 'Proof photo',
  'common.or': 'or',
  'common.showPassword': 'Show password',
  'common.hidePassword': 'Hide password',
  'common.offlineTitle': "You're offline",
  'common.notAccepted': 'Not accepted',
  'common.sending': 'Sending…',
  'common.waitingRetry': 'Waiting to retry',
  'common.recordedPhotoFailed': 'Recorded · photo not uploaded',
  'common.recordedPhotoUploading': 'Recorded · photo uploading',
  'common.scanNotFound': 'Scan not found',
  'common.scanNotFoundMessage': 'This scan is no longer on the device.',
  'common.statusA11y': 'Status: {status}',
  'common.priorityA11y': 'Priority: {priority}',
  'time.am': 'AM',
  'time.pm': 'PM',

  'status.due': 'Pending',
  'status.done': 'Done',
  'status.overdue': 'Overdue',
  'status.missed': 'Missed',
  'status.pending': 'Pending sync',
  'priority.high': 'High',
  'priority.medium': 'Medium',
  'priority.low': 'Low',

  'errors.generic': 'Something went wrong. Please try again.',
  'errors.network': 'No connection. Check your internet and try again.',
  'errors.timeout': 'The server is taking too long. Please try again.',
  'errors.invalidCredentials': 'Invalid email or password.',
  'errors.rateLimited': 'Too many attempts. Please wait a minute and try again.',
  'errors.unavailable': 'The service is temporarily unavailable. Please try again shortly.',
  'errors.emailUnavailable': "We couldn't create an account with that email.",
  'errors.sessionEnded': 'Your session has ended. Please log in again.',
  'errors.server': 'Something went wrong on our side. Please try again.',
  'errors.adminAccount': 'This app is for cleaning staff. Please use the web dashboard.',

  'reject.qrInvalid.title': 'QR code not valid',
  'reject.qrInvalid.message': "This room's QR code was replaced or isn't valid. Scan the new code on the door.",
  'reject.notAssigned.title': 'Not your room',
  'reject.notAssigned.message': "You aren't scheduled to clean this room. Check with your supervisor.",
  'reject.outOfRange.title': 'Scan time not accepted',
  'reject.outOfRange.message': "The device time is too far from the server time. Check your phone's date and time settings.",
  'reject.conflict.title': 'Scan conflict',
  'reject.conflict.message': 'This scan clashes with another record. Scan the room again.',
  'reject.validation.title': 'Scan not accepted',
  'reject.validation.message': 'The scan details were not accepted. Scan the room again.',
  'reject.default.title': 'Scan not accepted',
  'reject.default.message': 'The server refused this scan. Scan the room again.',

  'validation.email': 'Enter a valid email address',
  'validation.password': 'Password must be 8–72 characters with a letter and a digit',
  'validation.name': 'Enter your full name',
  'validation.invalid': 'Check this field',
  'validation.passwordsMismatch': 'The passwords do not match',

  'auth.signInSubtitle': 'Sign in to continue',
  'auth.sessionEndedTitle': 'Session ended',
  'auth.sessionEndedMessage': 'Please log in again. Scans saved on this device are kept and will sync.',
  'auth.email': 'Email address',
  'auth.password': 'Password',
  'auth.forgotLink': 'Forgot password?',
  'auth.signIn': 'Sign In',
  'auth.noAccount': "Don't have an account?",
  'auth.signUp': 'Sign up',
  'auth.checkInbox': 'Check your inbox',
  'auth.checkInboxSubtitle': 'Confirm your email, then log in.',
  'auth.backToLogin': 'Back to log in',
  'auth.createAccount': 'Create account',
  'auth.createSubtitle': 'Create your cleaning staff account.',
  'auth.fullName': 'Full name',
  'auth.passwordHint': 'At least 8 characters, with a letter and a digit.',
  'auth.confirmPassword': 'Confirm password',
  'auth.haveAccount': 'Already have an account?',
  'auth.signInLink': 'Sign in',
  'auth.forgotTitle': 'Forgot password?',
  'auth.forgotSubtitle': "Enter your email and we'll send you a link to reset your password.",
  'auth.checkEmail': 'Check your email',
  'auth.resetSent': 'If an account exists for this email, a reset link has been sent.',
  'auth.sendReset': 'Send reset link',

  'tabs.home': 'Home',
  'tabs.homeA11y': "Home, today's rooms",
  'tabs.history': 'History',
  'tabs.scan': 'Scan',
  'tabs.scanA11y': 'Scan a room QR code',
  'tabs.profile': 'Profile',
  'tabs.sync': 'Sync',
  'tabs.syncWaitingA11y': 'Sync, {count} waiting',

  'rooms.morning': 'Good morning',
  'rooms.afternoon': 'Good afternoon',
  'rooms.evening': 'Good evening',
  'rooms.hello': 'Hello, {name}',
  'rooms.tasksFor': 'Here are your tasks for {date}',
  'rooms.title': 'Today',
  'rooms.subtitle': '{date} · {name}',
  'rooms.pendingA11y': '{count} scans waiting to sync',
  'rooms.statRooms': 'Rooms',
  'rooms.statDone': 'Done',
  'rooms.statPending': 'Pending',
  'rooms.offlineMessage': 'Scans are saved on this device and sync automatically.',
  'rooms.lastLoaded': 'Showing the last loaded list.',
  'rooms.today': 'Schedule',
  'rooms.seeAll': 'See all',
  'rooms.seeAllA11y': 'See all rooms',
  'rooms.count_one': '{count} room',
  'rooms.count_other': '{count} rooms',
  'rooms.search': 'Search rooms',
  'rooms.allFloors': 'All floors',
  'rooms.filterAll': 'All',
  'rooms.loadError': "Couldn't load your rooms",
  'rooms.empty': 'No rooms scheduled for you today',
  'rooms.emptyMessage': 'When a room is assigned to you, it shows up here.',
  'rooms.noMatch': 'No rooms match your filters',
  'rooms.clearFilters': 'Clear filters',
  'rooms.cardA11y': '{name}, floor {floor}, {from} to {to}',
  'rooms.priorityPart': ', {priority} priority',
  'rooms.cardHint': 'Shows the room details',
  'rooms.due': 'Due: {window}',
  'rooms.cleanedAt': 'Cleaned at {time}',
  'rooms.pendingSaved': 'Your scan is saved on this device and will sync.',
  'rooms.scanHint': 'Scan the QR code on the door when you enter to record the cleaning.',
  'rooms.scanQr': 'Scan QR',

  'scan.notCpm': 'Not a Cleaning Plan QR code.',
  'scan.saveFailed': 'The scan could not be saved. Please try again.',
  'scan.scanned': '{room} scanned',
  'scan.roomScanned': 'Room scanned',
  'scan.cameraNeeded': 'Camera access needed',
  'scan.cameraWhy': 'The camera is used to scan the QR code on each room door, so a cleaning counts only when you are there.',
  'scan.cameraOff': 'Camera access is turned off for Cleaning Plan. Turn it on in Settings to scan rooms.',
  'scan.allowCamera': 'Allow camera',
  'scan.openSettings': 'Open Settings',
  'scan.closeScanner': 'Close scanner',
  'scan.flash': 'Flash',
  'scan.torch': 'Torch',
  'scan.offline': 'Offline – scans are saved',
  'scan.hint': 'Scan Room QR Code',

  'checklist.title': 'Cleaning Checklist',
  'checklist.saveFailed': 'Could not save your choices. Your scan is still saved.',
  'checklist.photoFailed': 'The photo could not be taken. You can try again or continue without it.',
  'checklist.removeFailed': 'The photo could not be removed. Try again.',
  'checklist.backToRooms': 'Back to rooms',
  'checklist.takePhoto': 'Take photo',
  'checklist.scannedAt': 'Scanned at {time}',
  'checklist.confirmedOnSync': ' · confirmed when it syncs',
  'checklist.scanned': 'Scanned',
  'checklist.tasks': 'Tasks',
  'checklist.selectAllA11y': 'Select all',
  'checklist.selectAll': 'Select All',
  'checklist.noChecklist': 'No checklist for this scan.',
  'checklist.addPhotoTitle': 'Add Photo',
  'checklist.optional': '(Optional)',
  'checklist.photoPreview': 'Proof photo preview',
  'checklist.retake': 'Retake',
  'checklist.remove': 'Remove',
  'checklist.addPhotoA11y': 'Add photo',
  'checklist.addPhoto': 'Add Photo',
  'checklist.confirm': 'Confirm Completion',
  'checklist.skip': 'Skip',
  'checklist.lateTitle': 'Outside the cleaning window',
  'checklist.lateMessage': "You're outside this room's cleaning window ({window}). This will be saved as a late scan.",

  'confirm.alreadyTitle': 'Already recorded',
  'confirm.alreadyMessage': 'This cleaning was already on the server. Nothing was counted twice.',
  'confirm.completedTitle': 'Cleaning Completed!',
  'confirm.completedMessage': '{room} has been cleaned successfully.',
  'confirm.theRoom': 'The room',
  'confirm.room': 'Room',
  'confirm.time': 'Time',
  'confirm.badgeSynced': 'Synced',
  'confirm.badgeLate': 'Late',
  'confirm.badgeRejected': 'Rejected',
  'confirm.badgeSyncing': 'Syncing',
  'confirm.badgeSaved': 'Saved locally',
  'confirm.badgeOffline': 'Offline',
  'confirm.badgeUnknown': 'Unknown',
  'confirm.syncingTitle': 'Sync in Progress',
  'confirm.syncingMessage': 'Uploading your scan… You can keep using the app while it syncs.',
  'confirm.savedTitle': 'Saved on this device',
  'confirm.savedMessage_one': 'It will sync automatically in a moment. {count} scan waiting.',
  'confirm.savedMessage_other': 'It will sync automatically in a moment. {count} scans waiting.',
  'confirm.offlineTitle': 'No Internet Connection',
  'confirm.offlineMessage': 'Your scan has been saved and will sync automatically when the connection returns.',
  'confirm.queueA11y': '{count} in queue',
  'confirm.queueItems_one': '{count} item in queue',
  'confirm.queueItems_other': '{count} items in queue',
  'confirm.savedOnDevice': 'Saved on this device',
  'confirm.clockTitle': 'Check your device clock',
  'confirm.clockMessage': 'Your device clock looks wrong. Check the date and time settings. The scan is saved and flagged.',
  'confirm.viewDetails': 'View Details',
  'confirm.backHome': 'Back to Home',
  'confirm.continue': 'Continue',
  'confirm.scanAnother': 'Scan another',
  'confirm.photoUploaded': 'Photo uploaded',
  'confirm.photoFailed': 'Photo could not be uploaded. The cleaning is still recorded.',
  'confirm.photoLater': 'Photo will upload after the scan syncs',
  'confirm.lateTitle': 'Late scan',
  'confirm.lateMessage': 'You scanned {room} at {time}, outside its cleaning window ({window}). The scan is saved as proof, but the room still counts as overdue. Ask your supervisor if needed.',
  'confirm.lateMessageNoWindow': 'You scanned {room} at {time}, outside its cleaning window. The scan is saved as proof, but the room still counts as overdue. Ask your supervisor if needed.',

  'history.title': 'History',
  'history.onDevice': 'On this device',
  'history.loadError': "Couldn't load your history",
  'history.noPeriod': 'No cleanings in this period',
  'history.showAll': 'Show all',
  'history.empty': 'No cleanings yet',
  'history.emptyMessage': "Scan a room's QR code to get started.",
  'history.periodAll': 'All',
  'history.periodToday': 'Today',
  'history.periodWeek': 'This Week',
  'history.periodMonth': 'This Month',
  'history.outsideA11y': ', outside the window',
  'history.checklistCount': '• Checklist {done}/{total}',
  'history.outsideWindow': 'Outside window',
  'history.clockOff': 'Device clock off',
  'history.noPhoto': 'No photo',
  'history.late': 'Late',
  'history.lateA11y': ', late scan, outside the cleaning window',

  'sync.title': 'Sync',
  'sync.notAvailableOffline': 'Not available offline',
  'sync.waitingSection': 'Waiting to sync',
  'sync.empty': 'Nothing is waiting on this device.',
  'sync.progress_one': '{done} of {count} item',
  'sync.progress_other': '{done} of {count} items',
  'sync.checking': 'Checking for changes…',
  'sync.offlineMessage_one': '{count} item will sync automatically when the connection returns.',
  'sync.offlineMessage_other': '{count} items will sync automatically when the connection returns.',
  'sync.errorTitle': "Sync couldn't finish",
  'sync.errorSession': 'Your session has ended. Log in again; your scans stay on this device.',
  'sync.errorWaiting_one': '{count} item still waiting. Try again.',
  'sync.errorWaiting_other': '{count} items still waiting. Try again.',
  'sync.waitingMessage': 'They sync automatically in a moment.',
  'sync.allSynced': 'All synced',
  'sync.lastSync': 'Last sync {time}',
  'sync.everything': 'Everything on this device is on the server.',
  'sync.draft': 'Checklist step open',

  'profile.title': 'Profile',
  'profile.role': 'Cleaning Staff',
  'profile.online': 'Online',
  'profile.offline': 'Offline',
  'profile.logoutTitle': 'Log out?',
  'profile.logoutUnsent_one': '{count} scan is not synced yet. It stays on this device and syncs after you log in again.',
  'profile.logoutUnsent_other': '{count} scans are not synced yet. They stay on this device and sync after you log in again.',
  'profile.logoutSafe': 'You can log in again at any time.',
  'profile.logout': 'Log out',
  'profile.logoutButton': 'Log Out',
  'profile.syncStatus': 'Sync Status',
  'profile.allData': 'All data synced',
  'profile.waitingSummary': '{unsent} waiting · {rejected} not accepted',
  'profile.lastSync': 'Last sync {time}',
  'profile.notYet': 'not yet',
  'profile.photosNotUploaded': 'Photos not uploaded',
  'profile.settings': 'App Settings',
  'profile.about': 'About',
  'profile.help': 'Help & Support',
  'profile.rejectedBanner': 'Some scans were not accepted. See Sync for the reason.',

  'settings.appearance': 'Appearance',
  'settings.themeSystem': 'System',
  'settings.themeLight': 'Light',
  'settings.themeDark': 'Dark',
  'settings.themeA11y': '{mode} theme',
  'settings.language': 'Language',
  'settings.restartToApply': 'Restart the app to apply the layout direction.',
  'settings.server': 'Server',
  'settings.version': 'App version',
  'settings.storage': 'Storage on this device',
  'settings.syncedKept': 'Synced scans kept on this device',
  'settings.syncedKeptValue': '{count} (removed automatically after 7 days)',
  'settings.clearTitle': 'Clear synced history?',
  'settings.clearMessage': 'Scans already on the server are removed from this device only. Nothing waiting to sync is touched.',
  'settings.clear': 'Clear',
  'settings.clearDone_one': '{count} synced scan removed from this device.',
  'settings.clearDone_other': '{count} synced scans removed from this device.',
  'settings.clearFailed': 'The history could not be cleared. Please try again.',
  'settings.clearButton': 'Clear synced history from this device',

  'about.version': 'Version {version}',
  'about.body':
    'Cleaning Plan Manager helps cleaning staff see the rooms scheduled for them today and record each cleaning by scanning the QR code on the room door. Scans are saved on the phone first, so they are never lost, and sync to the server automatically when there is a connection.',
  'help.q1': 'How do I record a cleaning?',
  'help.a1': 'Open Scan and point the camera at the QR code on the room door. A cleaning counts only through a scan. You can then tick the checklist and add a photo, or skip them.',
  'help.q2': 'What happens when I have no internet?',
  'help.a2': 'Keep scanning. Every scan is saved on this phone first and syncs automatically when the connection returns. The Sync tab shows what is waiting.',
  'help.q3': 'A scan says "not accepted". What do I do?',
  'help.a3': 'The server refused it, for example because the QR code was replaced or the room is not on your schedule. The reason is shown on the Sync tab. Scan the room again, or ask your supervisor.',
  'help.q4': 'Who do I contact for help?',
  'help.a4': 'Your admin or supervisor. They manage the rooms, the schedules and your account in the web dashboard.',

  'root.startError': 'The app could not start',
  'root.crashMessage': 'Your saved scans are safe on this device. Try again to continue.',
  'root.notFound': 'Page not found',
  'root.notFoundMessage': "This screen doesn't exist.",
  'root.goRooms': 'Go to my rooms',
} as const;

export type TranslationKey = keyof typeof en;
type Dictionary = Readonly<Record<TranslationKey, string>>;

const ar: Dictionary = {
  'common.appName': 'مدير خطة التنظيف',
  'common.back': 'رجوع',
  'common.close': 'إغلاق',
  'common.cancel': 'إلغاء',
  'common.tryAgain': 'حاول مرة أخرى',
  'common.somethingWrong': 'حدث خطأ ما',
  'common.dismiss': 'تجاهل',
  'common.unverifiedRoom': 'غرفة لم يتم التحقق منها',
  'common.syncNow': 'مزامنة الآن',
  'common.syncNowLower': 'مزامنة الآن',
  'common.syncing': 'جارٍ المزامنة…',
  'common.floor': 'الطابق {floor}',
  'common.roomPhoto': 'صورة الغرفة',
  'common.proofPhoto': 'صورة الإثبات',
  'common.or': 'أو',
  'common.showPassword': 'إظهار كلمة المرور',
  'common.hidePassword': 'إخفاء كلمة المرور',
  'common.offlineTitle': 'أنت غير متصل بالإنترنت',
  'common.notAccepted': 'غير مقبول',
  'common.sending': 'جارٍ الإرسال…',
  'common.waitingRetry': 'بانتظار إعادة المحاولة',
  'common.recordedPhotoFailed': 'تم التسجيل · لم يتم رفع الصورة',
  'common.recordedPhotoUploading': 'تم التسجيل · جارٍ رفع الصورة',
  'common.scanNotFound': 'لم يتم العثور على المسح',
  'common.scanNotFoundMessage': 'هذا المسح لم يعد موجودًا على الجهاز.',
  'common.statusA11y': 'الحالة: {status}',
  'common.priorityA11y': 'الأولوية: {priority}',
  'time.am': 'ص',
  'time.pm': 'م',

  'status.due': 'قيد الانتظار',
  'status.done': 'تم',
  'status.overdue': 'متأخر',
  'status.missed': 'فائت',
  'status.pending': 'بانتظار المزامنة',
  'priority.high': 'عالية',
  'priority.medium': 'متوسطة',
  'priority.low': 'منخفضة',

  'errors.generic': 'حدث خطأ ما. يرجى المحاولة مرة أخرى.',
  'errors.network': 'لا يوجد اتصال. تحقق من الإنترنت وحاول مرة أخرى.',
  'errors.timeout': 'الخادم يستغرق وقتًا طويلًا. يرجى المحاولة مرة أخرى.',
  'errors.invalidCredentials': 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
  'errors.rateLimited': 'محاولات كثيرة جدًا. يرجى الانتظار دقيقة ثم المحاولة مرة أخرى.',
  'errors.unavailable': 'الخدمة غير متاحة مؤقتًا. يرجى المحاولة بعد قليل.',
  'errors.emailUnavailable': 'تعذّر إنشاء حساب بهذا البريد الإلكتروني.',
  'errors.sessionEnded': 'انتهت جلستك. يرجى تسجيل الدخول مرة أخرى.',
  'errors.server': 'حدث خطأ من جهتنا. يرجى المحاولة مرة أخرى.',
  'errors.adminAccount': 'هذا التطبيق مخصص لعمال النظافة. يرجى استخدام لوحة التحكم على الويب.',

  'reject.qrInvalid.title': 'رمز QR غير صالح',
  'reject.qrInvalid.message': 'تم استبدال رمز QR لهذه الغرفة أو أنه غير صالح. امسح الرمز الجديد على الباب.',
  'reject.notAssigned.title': 'ليست غرفتك',
  'reject.notAssigned.message': 'لست مكلفًا بتنظيف هذه الغرفة. راجع مشرفك.',
  'reject.outOfRange.title': 'وقت المسح غير مقبول',
  'reject.outOfRange.message': 'وقت الجهاز بعيد جدًا عن وقت الخادم. تحقق من إعدادات التاريخ والوقت في هاتفك.',
  'reject.conflict.title': 'تعارض في المسح',
  'reject.conflict.message': 'هذا المسح يتعارض مع سجل آخر. امسح الغرفة مرة أخرى.',
  'reject.validation.title': 'المسح غير مقبول',
  'reject.validation.message': 'لم يتم قبول بيانات المسح. امسح الغرفة مرة أخرى.',
  'reject.default.title': 'المسح غير مقبول',
  'reject.default.message': 'رفض الخادم هذا المسح. امسح الغرفة مرة أخرى.',

  'validation.email': 'أدخل بريدًا إلكترونيًا صحيحًا',
  'validation.password': 'يجب أن تتكون كلمة المرور من 8 إلى 72 حرفًا وتحتوي على حرف ورقم',
  'validation.name': 'أدخل اسمك الكامل',
  'validation.invalid': 'تحقق من هذا الحقل',
  'validation.passwordsMismatch': 'كلمتا المرور غير متطابقتين',

  'auth.signInSubtitle': 'سجّل الدخول للمتابعة',
  'auth.sessionEndedTitle': 'انتهت الجلسة',
  'auth.sessionEndedMessage': 'يرجى تسجيل الدخول مرة أخرى. عمليات المسح المحفوظة على هذا الجهاز باقية وستتم مزامنتها.',
  'auth.email': 'البريد الإلكتروني',
  'auth.password': 'كلمة المرور',
  'auth.forgotLink': 'نسيت كلمة المرور؟',
  'auth.signIn': 'تسجيل الدخول',
  'auth.noAccount': 'ليس لديك حساب؟',
  'auth.signUp': 'إنشاء حساب',
  'auth.checkInbox': 'تحقق من بريدك الوارد',
  'auth.checkInboxSubtitle': 'أكّد بريدك الإلكتروني، ثم سجّل الدخول.',
  'auth.backToLogin': 'العودة إلى تسجيل الدخول',
  'auth.createAccount': 'إنشاء حساب',
  'auth.createSubtitle': 'أنشئ حسابك كعامل نظافة.',
  'auth.fullName': 'الاسم الكامل',
  'auth.passwordHint': '8 أحرف على الأقل، تحتوي على حرف ورقم.',
  'auth.confirmPassword': 'تأكيد كلمة المرور',
  'auth.haveAccount': 'لديك حساب بالفعل؟',
  'auth.signInLink': 'تسجيل الدخول',
  'auth.forgotTitle': 'نسيت كلمة المرور؟',
  'auth.forgotSubtitle': 'أدخل بريدك الإلكتروني وسنرسل لك رابطًا لإعادة تعيين كلمة المرور.',
  'auth.checkEmail': 'تحقق من بريدك الإلكتروني',
  'auth.resetSent': 'إذا كان هناك حساب بهذا البريد الإلكتروني، فقد تم إرسال رابط إعادة التعيين.',
  'auth.sendReset': 'إرسال رابط إعادة التعيين',

  'tabs.home': 'الرئيسية',
  'tabs.homeA11y': 'الرئيسية، غرف اليوم',
  'tabs.history': 'السجل',
  'tabs.scan': 'مسح',
  'tabs.scanA11y': 'مسح رمز QR للغرفة',
  'tabs.profile': 'الملف الشخصي',
  'tabs.sync': 'المزامنة',
  'tabs.syncWaitingA11y': 'المزامنة، {count} بالانتظار',

  'rooms.morning': 'صباح الخير',
  'rooms.afternoon': 'مساء الخير',
  'rooms.evening': 'مساء الخير',
  'rooms.hello': 'أهلًا، {name}',
  'rooms.tasksFor': 'هذه مهامك ليوم {date}',
  'rooms.title': 'اليوم',
  'rooms.subtitle': '{date} · {name}',
  'rooms.pendingA11y': 'عمليات مسح بانتظار المزامنة: {count}',
  'rooms.statRooms': 'الغرف',
  'rooms.statDone': 'تم',
  'rooms.statPending': 'قيد الانتظار',
  'rooms.offlineMessage': 'يتم حفظ عمليات المسح على هذا الجهاز ومزامنتها تلقائيًا.',
  'rooms.lastLoaded': 'يتم عرض آخر قائمة تم تحميلها.',
  'rooms.today': 'الجدول',
  'rooms.seeAll': 'عرض الكل',
  'rooms.seeAllA11y': 'عرض كل الغرف',
  'rooms.count_one': 'غرفة واحدة',
  'rooms.count_other': 'عدد الغرف: {count}',
  'rooms.search': 'البحث عن غرفة',
  'rooms.allFloors': 'كل الطوابق',
  'rooms.filterAll': 'الكل',
  'rooms.loadError': 'تعذّر تحميل غرفك',
  'rooms.empty': 'لا توجد غرف مجدولة لك اليوم',
  'rooms.emptyMessage': 'عند تكليفك بغرفة، ستظهر هنا.',
  'rooms.noMatch': 'لا توجد غرف تطابق عوامل التصفية',
  'rooms.clearFilters': 'مسح عوامل التصفية',
  'rooms.cardA11y': '{name}، الطابق {floor}، من {from} إلى {to}',
  'rooms.priorityPart': '، أولوية {priority}',
  'rooms.cardHint': 'يعرض تفاصيل الغرفة',
  'rooms.due': 'الموعد: {window}',
  'rooms.cleanedAt': 'تم التنظيف الساعة {time}',
  'rooms.pendingSaved': 'تم حفظ المسح على هذا الجهاز وستتم مزامنته.',
  'rooms.scanHint': 'امسح رمز QR على الباب عند دخولك لتسجيل التنظيف.',
  'rooms.scanQr': 'مسح رمز QR',

  'scan.notCpm': 'هذا ليس رمز QR خاصًا بخطة التنظيف.',
  'scan.saveFailed': 'تعذّر حفظ المسح. يرجى المحاولة مرة أخرى.',
  'scan.scanned': 'تم مسح {room}',
  'scan.roomScanned': 'تم مسح الغرفة',
  'scan.cameraNeeded': 'مطلوب إذن الكاميرا',
  'scan.cameraWhy': 'تُستخدم الكاميرا لمسح رمز QR على باب كل غرفة، حتى يُحتسب التنظيف فقط عند وجودك هناك.',
  'scan.cameraOff': 'إذن الكاميرا متوقف لتطبيق خطة التنظيف. فعّله من الإعدادات لمسح الغرف.',
  'scan.allowCamera': 'السماح بالكاميرا',
  'scan.openSettings': 'فتح الإعدادات',
  'scan.closeScanner': 'إغلاق الماسح',
  'scan.flash': 'الفلاش',
  'scan.torch': 'الكشاف',
  'scan.offline': 'غير متصل – يتم حفظ عمليات المسح',
  'scan.hint': 'امسح رمز QR للغرفة',

  'checklist.title': 'قائمة مهام التنظيف',
  'checklist.saveFailed': 'تعذّر حفظ اختياراتك. المسح لا يزال محفوظًا.',
  'checklist.photoFailed': 'تعذّر التقاط الصورة. يمكنك المحاولة مرة أخرى أو المتابعة بدونها.',
  'checklist.removeFailed': 'تعذّر حذف الصورة. حاول مرة أخرى.',
  'checklist.backToRooms': 'العودة إلى الغرف',
  'checklist.takePhoto': 'التقاط صورة',
  'checklist.scannedAt': 'تم المسح الساعة {time}',
  'checklist.confirmedOnSync': ' · يتم التأكيد عند المزامنة',
  'checklist.scanned': 'تم المسح',
  'checklist.tasks': 'المهام',
  'checklist.selectAllA11y': 'تحديد الكل',
  'checklist.selectAll': 'تحديد الكل',
  'checklist.noChecklist': 'لا توجد قائمة مهام لهذا المسح.',
  'checklist.addPhotoTitle': 'إضافة صورة',
  'checklist.optional': '(اختياري)',
  'checklist.photoPreview': 'معاينة صورة الإثبات',
  'checklist.retake': 'إعادة الالتقاط',
  'checklist.remove': 'حذف',
  'checklist.addPhotoA11y': 'إضافة صورة',
  'checklist.addPhoto': 'إضافة صورة',
  'checklist.confirm': 'تأكيد الإنجاز',
  'checklist.skip': 'تخطي',
  'checklist.lateTitle': 'خارج موعد التنظيف',
  'checklist.lateMessage': 'أنت خارج موعد تنظيف هذه الغرفة ({window}). سيتم حفظ هذا المسح كمسح متأخر.',

  'confirm.alreadyTitle': 'مسجّل مسبقًا',
  'confirm.alreadyMessage': 'هذا التنظيف موجود بالفعل على الخادم. لم يُحتسب أي شيء مرتين.',
  'confirm.completedTitle': 'تم التنظيف بنجاح!',
  'confirm.completedMessage': 'تم تنظيف {room} بنجاح.',
  'confirm.theRoom': 'الغرفة',
  'confirm.room': 'الغرفة',
  'confirm.time': 'الوقت',
  'confirm.badgeSynced': 'تمت المزامنة',
  'confirm.badgeLate': 'متأخر',
  'confirm.badgeRejected': 'مرفوض',
  'confirm.badgeSyncing': 'جارٍ المزامنة',
  'confirm.badgeSaved': 'محفوظ على الجهاز',
  'confirm.badgeOffline': 'غير متصل',
  'confirm.badgeUnknown': 'غير معروف',
  'confirm.syncingTitle': 'جارٍ المزامنة',
  'confirm.syncingMessage': 'جارٍ رفع المسح… يمكنك متابعة استخدام التطبيق أثناء المزامنة.',
  'confirm.savedTitle': 'تم الحفظ على هذا الجهاز',
  'confirm.savedMessage_one': 'ستتم المزامنة تلقائيًا بعد لحظات. مسح واحد بالانتظار.',
  'confirm.savedMessage_other': 'ستتم المزامنة تلقائيًا بعد لحظات. عمليات المسح بالانتظار: {count}.',
  'confirm.offlineTitle': 'لا يوجد اتصال بالإنترنت',
  'confirm.offlineMessage': 'تم حفظ المسح وستتم مزامنته تلقائيًا عند عودة الاتصال.',
  'confirm.queueA11y': 'في قائمة الانتظار: {count}',
  'confirm.queueItems_one': 'عنصر واحد في قائمة الانتظار',
  'confirm.queueItems_other': 'العناصر في قائمة الانتظار: {count}',
  'confirm.savedOnDevice': 'محفوظ على هذا الجهاز',
  'confirm.clockTitle': 'تحقق من ساعة جهازك',
  'confirm.clockMessage': 'يبدو أن ساعة جهازك غير صحيحة. تحقق من إعدادات التاريخ والوقت. تم حفظ المسح ووضع علامة عليه.',
  'confirm.viewDetails': 'عرض التفاصيل',
  'confirm.backHome': 'العودة إلى الرئيسية',
  'confirm.continue': 'متابعة',
  'confirm.scanAnother': 'مسح غرفة أخرى',
  'confirm.photoUploaded': 'تم رفع الصورة',
  'confirm.photoFailed': 'تعذّر رفع الصورة. التنظيف لا يزال مسجّلًا.',
  'confirm.photoLater': 'سيتم رفع الصورة بعد مزامنة المسح',
  'confirm.lateTitle': 'مسح متأخر',
  'confirm.lateMessage': 'قمت بمسح {room} الساعة {time}، خارج موعد التنظيف ({window}). تم حفظ المسح كإثبات، لكن الغرفة لا تزال تُحتسب متأخرة. راجع المشرف إذا لزم الأمر.',
  'confirm.lateMessageNoWindow': 'قمت بمسح {room} الساعة {time}، خارج موعد التنظيف. تم حفظ المسح كإثبات، لكن الغرفة لا تزال تُحتسب متأخرة. راجع المشرف إذا لزم الأمر.',

  'history.title': 'السجل',
  'history.onDevice': 'على هذا الجهاز',
  'history.loadError': 'تعذّر تحميل السجل',
  'history.noPeriod': 'لا توجد عمليات تنظيف في هذه الفترة',
  'history.showAll': 'عرض الكل',
  'history.empty': 'لا توجد عمليات تنظيف بعد',
  'history.emptyMessage': 'امسح رمز QR لغرفة للبدء.',
  'history.periodAll': 'الكل',
  'history.periodToday': 'اليوم',
  'history.periodWeek': 'هذا الأسبوع',
  'history.periodMonth': 'هذا الشهر',
  'history.outsideA11y': '، خارج الموعد',
  'history.checklistCount': '• قائمة المهام {done}/{total}',
  'history.outsideWindow': 'خارج الموعد',
  'history.clockOff': 'ساعة الجهاز غير دقيقة',
  'history.noPhoto': 'لا توجد صورة',
  'history.late': 'متأخر',
  'history.lateA11y': '، مسح متأخر خارج موعد التنظيف',

  'sync.title': 'المزامنة',
  'sync.notAvailableOffline': 'غير متاح بدون اتصال',
  'sync.waitingSection': 'بانتظار المزامنة',
  'sync.empty': 'لا يوجد شيء بالانتظار على هذا الجهاز.',
  'sync.progress_one': '{done} من عنصر واحد',
  'sync.progress_other': '{done} من {count}',
  'sync.checking': 'جارٍ التحقق من التغييرات…',
  'sync.offlineMessage_one': 'ستتم مزامنة عنصر واحد تلقائيًا عند عودة الاتصال.',
  'sync.offlineMessage_other': 'ستتم مزامنة العناصر ({count}) تلقائيًا عند عودة الاتصال.',
  'sync.errorTitle': 'تعذّر إكمال المزامنة',
  'sync.errorSession': 'انتهت جلستك. سجّل الدخول مرة أخرى؛ عمليات المسح باقية على هذا الجهاز.',
  'sync.errorWaiting_one': 'عنصر واحد لا يزال بالانتظار. حاول مرة أخرى.',
  'sync.errorWaiting_other': 'عناصر لا تزال بالانتظار: {count}. حاول مرة أخرى.',
  'sync.waitingMessage': 'ستتم مزامنتها تلقائيًا بعد لحظات.',
  'sync.allSynced': 'تمت مزامنة كل شيء',
  'sync.lastSync': 'آخر مزامنة {time}',
  'sync.everything': 'كل ما على هذا الجهاز موجود على الخادم.',
  'sync.draft': 'خطوة قائمة المهام مفتوحة',

  'profile.title': 'الملف الشخصي',
  'profile.role': 'عامل نظافة',
  'profile.online': 'متصل',
  'profile.offline': 'غير متصل',
  'profile.logoutTitle': 'تسجيل الخروج؟',
  'profile.logoutUnsent_one': 'هناك مسح واحد لم تتم مزامنته بعد. سيبقى على هذا الجهاز ويُزامن بعد تسجيل الدخول مرة أخرى.',
  'profile.logoutUnsent_other': 'عمليات مسح لم تتم مزامنتها بعد: {count}. ستبقى على هذا الجهاز وتُزامن بعد تسجيل الدخول مرة أخرى.',
  'profile.logoutSafe': 'يمكنك تسجيل الدخول مرة أخرى في أي وقت.',
  'profile.logout': 'تسجيل الخروج',
  'profile.logoutButton': 'تسجيل الخروج',
  'profile.syncStatus': 'حالة المزامنة',
  'profile.allData': 'تمت مزامنة كل البيانات',
  'profile.waitingSummary': '{unsent} بالانتظار · {rejected} غير مقبول',
  'profile.lastSync': 'آخر مزامنة {time}',
  'profile.notYet': 'لم تتم بعد',
  'profile.photosNotUploaded': 'صور لم يتم رفعها',
  'profile.settings': 'إعدادات التطبيق',
  'profile.about': 'حول التطبيق',
  'profile.help': 'المساعدة والدعم',
  'profile.rejectedBanner': 'لم يتم قبول بعض عمليات المسح. راجع صفحة المزامنة لمعرفة السبب.',

  'settings.appearance': 'المظهر',
  'settings.themeSystem': 'النظام',
  'settings.themeLight': 'فاتح',
  'settings.themeDark': 'داكن',
  'settings.themeA11y': 'المظهر {mode}',
  'settings.language': 'اللغة',
  'settings.restartToApply': 'أعد تشغيل التطبيق لتطبيق اتجاه الواجهة.',
  'settings.server': 'الخادم',
  'settings.version': 'إصدار التطبيق',
  'settings.storage': 'التخزين على هذا الجهاز',
  'settings.syncedKept': 'عمليات المسح المُزامنة المحفوظة على هذا الجهاز',
  'settings.syncedKeptValue': '{count} (تُحذف تلقائيًا بعد 7 أيام)',
  'settings.clearTitle': 'مسح السجل المُزامَن؟',
  'settings.clearMessage': 'تُحذف عمليات المسح الموجودة على الخادم من هذا الجهاز فقط. لن يتأثر أي شيء بانتظار المزامنة.',
  'settings.clear': 'مسح',
  'settings.clearDone_one': 'تم حذف مسح مُزامن واحد من هذا الجهاز.',
  'settings.clearDone_other': 'تم حذف عمليات مسح مُزامنة من هذا الجهاز: {count}.',
  'settings.clearFailed': 'تعذّر مسح السجل. يرجى المحاولة مرة أخرى.',
  'settings.clearButton': 'مسح السجل المُزامَن من هذا الجهاز',

  'about.version': 'الإصدار {version}',
  'about.body':
    'يساعد مدير خطة التنظيف عمال النظافة على معرفة الغرف المجدولة لهم اليوم وتسجيل كل عملية تنظيف بمسح رمز QR على باب الغرفة. يتم حفظ عمليات المسح على الهاتف أولًا حتى لا تضيع أبدًا، وتتم مزامنتها مع الخادم تلقائيًا عند توفر الاتصال.',
  'help.q1': 'كيف أسجّل عملية تنظيف؟',
  'help.a1': 'افتح صفحة المسح ووجّه الكاميرا نحو رمز QR على باب الغرفة. لا يُحتسب التنظيف إلا من خلال المسح. بعد ذلك يمكنك تحديد بنود قائمة المهام وإضافة صورة، أو تخطيها.',
  'help.q2': 'ماذا يحدث عند عدم وجود إنترنت؟',
  'help.a2': 'استمر في المسح. يتم حفظ كل مسح على هذا الهاتف أولًا ومزامنته تلقائيًا عند عودة الاتصال. تعرض صفحة المزامنة ما هو بالانتظار.',
  'help.q3': 'يظهر أن المسح "غير مقبول". ماذا أفعل؟',
  'help.a3': 'رفضه الخادم، مثلًا لأن رمز QR تم استبداله أو لأن الغرفة ليست في جدولك. يظهر السبب في صفحة المزامنة. امسح الغرفة مرة أخرى، أو اسأل مشرفك.',
  'help.q4': 'بمن أتواصل للمساعدة؟',
  'help.a4': 'المسؤول أو المشرف. هما من يديران الغرف والجداول وحسابك من لوحة التحكم على الويب.',

  'root.startError': 'تعذّر تشغيل التطبيق',
  'root.crashMessage': 'عمليات المسح المحفوظة آمنة على هذا الجهاز. حاول مرة أخرى للمتابعة.',
  'root.notFound': 'الصفحة غير موجودة',
  'root.notFoundMessage': 'هذه الشاشة غير موجودة.',
  'root.goRooms': 'الذهاب إلى غرفي',
};

const DICTIONARIES: Readonly<Record<Language, Dictionary>> = { en, ar };

/** Intl locale per language. Arabic uses Egyptian formatting (the facility is in Cairo). */
const LOCALES: Readonly<Record<Language, string>> = { en: 'en-GB', ar: 'ar-EG' };

export type TranslationParams = Readonly<Record<string, string | number>>;

/** Keys that have `_one` / `_other` variants. */
export type PluralKey = { [K in TranslationKey]: K extends `${infer Base}_one` ? Base : never }[TranslationKey];

function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}

/** True when the running layout direction doesn't match the language yet (needs a restart). */
export function needsRestart(language: Language): boolean {
  return I18nManager.isRTL !== (language === 'ar');
}

/** React Native applies a forced direction only after the next app (re)load. */
function applyDirection(language: Language): void {
  const rtl = language === 'ar';
  I18nManager.allowRTL(rtl);
  I18nManager.forceRTL(rtl);
}

interface LanguageState {
  language: Language;
  setLanguage: (language: Language) => Promise<void>;
}

/**
 * The language preference (not a secret), persisted with the existing SecureStore dependency.
 * Changing it flips the layout direction: the bundle reloads in dev builds; release builds have no
 * reload API (expo-updates isn't installed), so Settings asks the user to restart the app.
 */
export const useLanguageStore = create<LanguageState>((set) => ({
  language: 'en',
  setLanguage: async (language) => {
    set({ language });
    try {
      await SecureStore.setItemAsync(LANGUAGE_KEY, language);
    } catch (error: unknown) {
      logger.warn('language preference not saved', { error: String(error) });
    }
    applyDirection(language);
    if (__DEV__ && needsRestart(language)) DevSettings.reload();
  },
}));

/** Reads the saved language once at start-up. A missing or broken value keeps English. */
export async function hydrateLanguage(): Promise<void> {
  try {
    const saved = await SecureStore.getItemAsync(LANGUAGE_KEY);
    if (isLanguage(saved)) useLanguageStore.setState({ language: saved });
  } catch (error: unknown) {
    logger.warn('language preference not loaded', { error: String(error) });
  }
  applyDirection(useLanguageStore.getState().language);
}

function activeLanguage(): Language {
  return useLanguageStore.getState().language;
}

const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

export function formatNumber(value: number, language: Language = activeLanguage()): string {
  const locale = LOCALES[language];
  let format = numberFormats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(locale);
    numberFormats.set(locale, format);
  }
  return format.format(value);
}

/** Dates and times in the active locale (formatters cached per locale and options). */
export function formatDate(value: Date | number, options: Intl.DateTimeFormatOptions, language: Language = activeLanguage()): string {
  const locale = LOCALES[language];
  const cacheKey = `${locale}|${JSON.stringify(options)}`;
  let format = dateFormats.get(cacheKey);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    dateFormats.set(cacheKey, format);
  }
  return format.format(value);
}

function interpolate(template: string, params: TranslationParams | undefined, language: Language): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match: string, name: string) => {
    const value = params[name];
    if (value === undefined) return match;
    return typeof value === 'number' ? formatNumber(value, language) : value;
  });
}

/** Translates outside React (pure helpers). Components use `useT()` so they re-render on change. */
export function t(key: TranslationKey, params?: TranslationParams, language: Language = activeLanguage()): string {
  return interpolate(DICTIONARIES[language][key], params, language);
}

/** A counted string: `<base>_one` for 1, `<base>_other` otherwise; `{count}` is filled in. */
export function tn(base: PluralKey, count: number, params?: TranslationParams, language: Language = activeLanguage()): string {
  const key = `${base}_${count === 1 ? 'one' : 'other'}` as TranslationKey;
  return t(key, { ...params, count }, language);
}

export interface Translator {
  t: (key: TranslationKey, params?: TranslationParams) => string;
  tn: (base: PluralKey, count: number, params?: TranslationParams) => string;
  formatDate: (value: Date | number, options: Intl.DateTimeFormatOptions) => string;
  formatNumber: (value: number) => string;
  language: Language;
}

const translators = new Map<Language, Translator>();

function translatorFor(language: Language): Translator {
  let translator = translators.get(language);
  if (!translator) {
    translator = {
      t: (key, params) => t(key, params, language),
      tn: (base, count, params) => tn(base, count, params, language),
      formatDate: (value, options) => formatDate(value, options, language),
      formatNumber: (value) => formatNumber(value, language),
      language,
    };
    translators.set(language, translator);
  }
  return translator;
}

/** The translator for the active language; the component re-renders when the language changes. */
export function useT(): Translator {
  return translatorFor(useLanguageStore((state) => state.language));
}

/** Directional icons (back, chevrons, arrows) are mirrored when the layout is right-to-left. */
export function isLayoutRTL(): boolean {
  return I18nManager.isRTL;
}
