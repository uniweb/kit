/**
 * @uniweb/kit
 *
 * Standard component library for Uniweb foundations.
 * All components, hooks, and utilities are exported from this single entry point.
 *
 * @example
 * import { Link, Image, Section, Render, useWebsite, cn } from '@uniweb/kit'
 */

// ============================================================================
// Components (Primitives)
// ============================================================================

// Navigation
export { Link } from './components/Link/index.js'
// A page's own addresses, below its own (`subroutes: true`) — see hooks/useSubroute.js
export { Subroutes, SubrouteLink } from './components/Subroutes/index.js'
export { Image } from './components/Image/index.js'
// Renders above the page from anywhere in the tree — see Overlay.jsx for why
// a plain fixed+z-index element cannot escape a layout area.
export { Overlay } from './components/Overlay/index.js'
export { SafeHtml } from './components/SafeHtml/index.js'
export { StructuredData, useStructuredDataIds, recordStructuredData } from './components/StructuredData/index.js'
export { Icon } from './components/Icon/index.js'

// Typography
export {
  Text,
  H1, H2, H3, H4, H5, H6,
  P, Span, Div,
  PlainText
} from './components/Text/index.js'

// Dates, in the page's language and on the day they name — see utils/dates.js
export { DateText } from './components/DateText/index.js'

// Media
export { Media } from './components/Media/index.js'
export { FileLogo } from './components/FileLogo/index.js'
export { MediaIcon } from './components/MediaIcon/index.js'

// Files
export { Asset } from './components/Asset/index.js'

// Data loading
export { DataPlaceholder } from './components/DataPlaceholder.jsx'

// A component whose code is fetched the first time it is drawn: an app, an editor, a map
export { onDemand } from './components/onDemand/index.js'

// A section's background, for a component that draws it itself (`background: 'self'`)
export { SectionBackground } from './components/SectionBackground/index.js'

// Social
export {
  SocialIcon,
  getSocialPlatform,
  isSocialLink,
  filterSocialLinks
} from './components/SocialIcon/index.jsx'

// ============================================================================
// Hooks
// ============================================================================

export {
  useWebsite,
  // Layer-3 data hooks — share the DataStore keyspace with Layer 1.
  useFetched,
  useCacheEntry,
  useWholeRecord,
  useQueryable,
  // A section's records, narrowed by what its visitor chooses, and past the first page.
  useRecords,
  useRouting,
  useActiveRoute,
  useSubroute,
  useGoBack,
  useVersion,
  useScrolled,
  useMobileMenu,
  useAccordion,
  useHeadings,
  useGridLayout,
  getGridClasses,
  // Viewport detection
  useInView,
  useIsInView,
  // Theme data hooks (runtime theme access)
  useThemeData,
  useColorContext,
  useAppearance,
  useThemeColor,
  useThemeColorVar,
  // Observable state bridges (page.state / website.state)
  usePageState,
  useWebsiteState,
  // Keyboard shortcuts (mechanism only — foundations choose every key)
  useShortcut,
  useShortcuts,
  useShortcutLabel,
  parseShortcut,
  matchesShortcut,
  formatShortcut,
  isApplePlatform,
  // Form submission lifecycle for foundation Form components
  useFormSubmit,
  // The state of an AUTHORED form — seeds defaults, tracks edits, keeps Files
  // out of the JSON payload. The foundation writes the controls and nothing else.
  useFormValues,
  valueAt,
  // Site tracking. `block.track(name, data)` is the common case and needs no
  // hook — these are for events with no block in hand and the consent gate a
  // banner sets. Scroll depth is the runtime's now; see hooks/index.js.
  useTracker,
  useTrackingConsent,
  useReadingDepth
} from './hooks/index.js'

// ============================================================================
// Utilities
// ============================================================================

export {
  cn,
  twMerge,
  twJoin,
  stripTags,
  isExternalUrl,
  isFileUrl,
  detectMediaType,
  parseIconRef,
  // Content utilities
  splitContent,
  // Heading anchors — one generator, shared by the renderers that stamp them
  // and by anything that links to one (see useHeadings).
  headingId,
  headingAnchor,
  numberAnchors,
  nodeText,
  // Href resolution (for foundations rendering their own links or prose HTML)
  applyBasePath,
  resolveRoute,
  resolveHref,
  resolveProseHrefs,
  // Runtime utilities (getChildBlockRenderer is internal — use ChildBlocks)
  getChildBlockRenderer,
  ChildBlocks,
  // Locale utilities
  LOCALE_DISPLAY_NAMES,
  getLocaleLabel,
  // Dates (DateText draws one)
  formatDate,
  dayOf,
  // Form submission utilities (low-level companion of useFormSubmit hook)
  submitForm,
  deriveSummary,
  resolveSubmitTarget,
  // Proof of work for a host-protected address (a visitor-request form, …)
  sendWithProof,
  prepareProof,
  fetchProof,
  solveChallenge,
  proofError,
  resolveServiceAddress,
  PROOF_HEADER,
  // Site services (search / submit / assistant / anything a host offers)
  resolveService,
  resolveServiceUrl,
  // ⭐ Call one of these before rendering UI for a service. False ⇒ draw nothing.
  isBackendEnabled,
  isSearchEnabled,
  isSubmitEnabled,
  isTrackingEnabled,
  isAssistantEnabled,
  // An act a section offers to count: a conversion or an engagement, as its author chose
  trackAction
} from './utils/index.js'

// ============================================================================
// Styled Components (Tailwind-based)
// ============================================================================

export { Section } from './styled/Section/index.js'
export { Render, SequenceElement } from './styled/Render/index.jsx'
export { Prose } from './styled/Prose/index.jsx'
export { Article } from './styled/Article/index.jsx'
export { Code, Alert, Warning, Table, Details, Divider } from './styled/Section/renderers/index.js'
export { Disclaimer } from './styled/Disclaimer/index.js'
export { Visual } from './styled/Visual/index.jsx'
export { ChildGrid } from './styled/ChildGrid/index.jsx'
export { Scene } from './styled/Scene/index.jsx'
export { Mermaid } from './styled/Mermaid/index.jsx'
export { Enlargeable } from './styled/Enlargeable/index.jsx'
export { EnlargeableImage } from './styled/Enlargeable/image.jsx'
export { LabeledImage } from './styled/LabeledImage/index.jsx'

// ============================================================================
// Search
// ============================================================================

export { createSearchClient, loadSearchIndex, clearSearchCache, emptyResult } from './search/client.js'
export { buildSnippet, highlightMatches, escapeHtml } from './search/snippets.js'
export { useSearch, useSearchIndex, useSearchShortcut, useSearchPrefetch } from './search/hooks.js'
