/**
 * @snds-design/dsa — design-system analytics.
 *
Public API: `scan`, `detectPatterns` (alias of `patterns`), `ratchet`, the
 * graph builder, and the types every report is made of.
 */
export { scan, type ScanReport } from "./scan.js";
export { patterns, patterns as detectPatterns, type PatternsOptions, type PatternsReport } from "./patterns.js";
export { ratchet, type RatchetOptions, type RatchetReport, type Baseline, type RatchetAction } from "./ratchet.js";
export { createRunContext, loadRunContext, type RunOptions, type RunContext, type ReportMeta } from "./run.js";
export { scanFromContext } from "./scan.js";
export { patternsFromContext } from "./patterns.js";
export { ratchetFromContext, compareCounts, type CountComparison } from "./ratchet.js";
export { compareScans, scanItems, prCommentMarkdown, isClean, pullRequestFromEnv, scanAtRef, PR_COMMENT_MARKER, type ScanDelta, type DeltaItem, type DeltaCategory, type ComparableScan, type MarkdownOptions, type PullRequestEnv } from "./pr-comment.js";
export { styleValuesInText, styleValuesFromReading, type StyleValueFinding } from "./metrics/style-values.js";
export { migrateSuiteConfig, isSuiteConfig, CONFIG_SCHEMA_URL, type MigrateResult, type MigrateOptions } from "./migrate.js";
export { ConfigSchema, loadConfig, findConfigFile, parseConfig, CONFIG_FILENAME, type DsaConfig, type DsaConfigInput, type LoadedConfig } from "./config.js";
export { buildGraph, listSourceFiles, reactAdapter, adapterFor, type CompositionGraph, type FileGraph, type Framework, type ElementNode, type ElementKind, type Location, type LocalComponentDecl, type ImportBinding, type SourceAdapter, type ReaderContext, type FileReader } from "./graph/index.js";
export { defineProfile, resolveProfile, loadProfile, isProfileSource, NEUTRAL_PROFILE, type DsaProfile, type ResolvedProfile, type ComponentEntry, type RoleOffer, type ProfileFiles, type ReadinessProvider, type ReadinessRow, type AgentProfile } from "./profile.js";
export { detectPatterns as detectPatternsInGraph, type SuggestionRecord, type Tier, type NearestExisting, type ParkedRecord, type PatternsSummary, type DetectPatternsInput, type DetectPatternsOutput } from "./detect/patterns.js";
export { toAnatomy, anatomyId, serializeAnatomy, renderAnatomy, type AnatomyNode, type AnatomyKind } from "./detect/anatomy.js";
export { loadDecisions, saveDecisions, ignoreCandidate, type DecisionsFile, type Decision, type DecisionStatus } from "./detect/decisions.js";
export { computeAdoption, findLookAlikes, type AdoptionMetrics, type Adoption, type Counts, type Inventory, type ComponentUsage, type CorrectUse, type OverrideFinding, type SpreadFinding, type LookAlikeFinding, type RawElementFinding, type AdoptionOptions, type ViolationCounts } from "./metrics/adoption.js";
export { componentFamilies, patternCatalog, canonicalComponent, familyOf, catalogComponentNames, type Family, type CatalogPattern } from "./data/index.js";
export { formatScan, formatPatterns, formatRatchet, table } from "./report/text.js";
export { checklistFromContext, readAnswers, AREAS as CHECKLIST_AREAS, ITEMS as CHECKLIST_ITEMS, ANSWERS_FILENAME, type ChecklistReport, type ChecklistResult, type ChecklistItem, type ChecklistOptions, type AreaScore, type AreaId, type ItemStatus, type Answer, type AnswersFile, type Detection } from "./checklist/index.js";
export { formatChecklist, checklistMarkdown } from "./report/checklist.js";
export { createProgram, type CliIo } from "./cli.js";
export { dsaVersion } from "./version.js";
export { buildSystemModel, discoverSources, type SystemModel, type SourceCandidate, type SourceDiscovery } from "./model/index.js";
export * as schemas from "./schema/index.js";
export { stripSystemComponents, systemImports, historyPairsInFile, parseHunks, canonicalProps, hashText, propsAt, type StripTarget, type Stripped, type HistoryPair, type Hunk } from "./bootstrap-labels.js";
export { LabelSchema, LABEL_METHODS, LABEL_HOW, parseLabels, readLabels, labelsJsonl, type Label, type LabelMethod } from "./labels.js";
export { defineAddon, findAddons, loadAddons, runAfterHooks, type DsaAddon, type AddonApi, type FoundAddon, type AfterRunHook, type AfterRunContext, type ServeRequest, type ServeRoute } from "./addons.js";
export { engineContext, useAddons, deployOf, liveGate, type EngineGlobals } from "./cli-engine.js";
export * from "./deploy/index.js";
export { STORE_SCHEMA, STORE_MIGRATIONS, STORE_TABLES, registerStore, openStore, hasStore, MissingStoreError, type Store, type StoreFactory } from "./engine/store.js";
export { runPipeline, reevaluateElements, type PipelineStage, type StageContext, type RunOptions as EngineRunOptions, type RunResult as EngineRunResult } from "./engine/pipeline.js";
export { engineConfig, engineExcludes, loadEngineContext, type EngineContext, type EngineContextOptions } from "./engine/from-dsa.js";
export { useSystem, system, type EngineSystem } from "./engine/system.js";
export { resolveHostRoot } from "./engine/paths.js";
export type { Config as EngineConfig } from "./engine/config.js";
export type { Finding, Target, Instance, Lookalike, VersionRow, TokenRow } from "./engine/types.js";
export type { ElementEval } from "./engine/elements.js";
