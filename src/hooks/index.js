export { useWebsite, default } from './useWebsite.js'
export { useFetched } from './useFetched.js'
export { useCacheEntry } from './useCacheEntry.js'
export { useWholeRecord } from './useWholeRecord.js'
export { useQueryable } from './useQueryable.js'
export { useRecords } from './useRecords.js'
export { useRouting } from './useRouting.js'
export { useActiveRoute } from './useActiveRoute.js'
export { useSubroute } from './useSubroute.js'
export { useGoBack } from './useGoBack.js'
export { useVersion } from './useVersion.js'
export { useScrolled } from './useScrolled.js'
export { useMobileMenu } from './useMobileMenu.js'
export { useAccordion } from './useAccordion.js'
export { useHeadings } from './useHeadings.js'
export { useGridLayout, getGridClasses } from './useGridLayout.js'
export { useInView, useIsInView } from './useInView.js'
export { usePageState } from './usePageState.js'
export { useWebsiteState } from './useWebsiteState.js'

// Keyboard shortcuts — the mechanism only; kit binds no keys of its own.
export {
  useShortcut,
  useShortcuts,
  useShortcutLabel,
  parseShortcut,
  matchesShortcut,
  formatShortcut,
  isApplePlatform
} from './useShortcut.js'

// Theme data hooks (runtime theme access)
export {
  useThemeData,
  useColorContext,
  useAppearance,
  useThemeColor,
  useThemeColorVar
} from './useThemeData.js'

// Form submission lifecycle for foundation Form components
export { useFormSubmit } from './useFormSubmit.js'
export { useFormValues, valueAt } from './useFormValues.js'

// Site tracking — one event stream.
// `block.track(name, data)` is the common case and needs no hook; these cover
// events with no block in hand, and the consent gate a banner sets.
//
// ⛔ `useScrollDepth` was here until 2026-08-19 and is RETIRED, not moved. It
// measured the DOCUMENT, so two long sections on one page reported the same
// number and any section added above silently rebased the series — and it had
// zero callers, so it never emitted anywhere. On pages composed of sections,
// `section_view` is the same signal with names attached. The case it looked
// like it served is `useReadingDepth` below, which measures one element.
export { useTracker } from './useTracker.js'
export { useTrackingConsent } from './useTrackingConsent.js'
// Reading depth through ONE long section — the foundation is the only party
// that knows a section is long-form, which is why it is opt-in and lives here.
export { useReadingDepth } from './useReadingDepth.js'
