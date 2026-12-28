import { isAbsolute, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  defineContextStrategy,
  validateContextStrategy,
  type ContextStrategy,
  type ContractIssue,
  type ValidationResult,
} from '@morning-start/dsh-context-sdk'

export interface ContextStrategyPackageManifest {
  readonly id: string
  readonly title: string
  readonly version: string
  readonly description?: string
}

/** Shape a community package exports as `contextStrategyPackage` (or default). */
export interface ContextStrategyPackage {
  readonly manifest: ContextStrategyPackageManifest
  readonly strategies: readonly ContextStrategy[]
}

export interface LoadedContextStrategyPackage {
  readonly specifier: string
  readonly manifest: ContextStrategyPackageManifest
  readonly strategies: readonly ContextStrategy[]
}

export type StrategyPackageFailureReason =
  | 'import-failed'
  | 'invalid-package'
  | 'invalid-manifest'
  | 'invalid-strategy'
  | 'duplicate-id'
  | 'register-failed'

export interface StrategyPackageFailure {
  readonly specifier: string
  readonly reason: StrategyPackageFailureReason
  readonly message: string
  readonly packageId?: string
  readonly strategyId?: string
}

export interface StrategyPackageLoadResult {
  readonly loaded: readonly LoadedContextStrategyPackage[]
  readonly failures: readonly StrategyPackageFailure[]
}

export interface StrategyPackageRegistrationResult extends StrategyPackageLoadResult {
  readonly registered: readonly { readonly packageId: string; readonly strategyId: string }[]
}

/** Only the registration surface the loader needs. Avoids depending on context-core. */
export interface StrategyRegistrar {
  registerStrategy(strategy: ContextStrategy): () => void
}

export interface LoadStrategyPackagesOptions {
  /** Base directory for relative specifiers. Defaults to process.cwd(). */
  readonly baseDir?: string
  /** Optional diagnostic callback for failures. */
  readonly onFailure?: (failure: StrategyPackageFailure) => void
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function failure(
  specifier: string,
  reason: StrategyPackageFailureReason,
  message: string,
  extra: { readonly packageId?: string; readonly strategyId?: string } = {},
): StrategyPackageFailure {
  return { specifier, reason, message, ...extra }
}

function validateManifest(value: unknown, basePath = 'manifest'): ValidationResult {
  const errors: ContractIssue[] = []
  if (!isObject(value)) {
    errors.push({ path: basePath, code: 'package/manifest-invalid', message: 'manifest must be an object' })
    return { ok: false, errors }
  }
  if (!nonEmptyString(value['id'])) errors.push({ path: `${basePath}.id`, code: 'package/id-invalid', message: 'id must be a non-empty string' })
  if (!nonEmptyString(value['title'])) errors.push({ path: `${basePath}.title`, code: 'package/title-invalid', message: 'title must be a non-empty string' })
  if (!nonEmptyString(value['version'])) errors.push({ path: `${basePath}.version`, code: 'package/version-invalid', message: 'version must be a non-empty string' })
  if (value['description'] !== undefined && typeof value['description'] !== 'string') {
    errors.push({ path: `${basePath}.description`, code: 'package/description-invalid', message: 'description must be a string when present' })
  }
  return { ok: errors.length === 0, errors }
}

/** Validate a manifest + strategies object without importing a module. */
export function validateContextStrategyPackage(value: unknown): ValidationResult {
  const errors: ContractIssue[] = []
  if (!isObject(value)) {
    errors.push({ path: 'package', code: 'package/invalid', message: 'package must be an object' })
    return { ok: false, errors }
  }
  errors.push(...validateManifest(value['manifest']).errors)
  if (!Array.isArray(value['strategies']) || value['strategies'].length === 0) {
    errors.push({ path: 'package.strategies', code: 'package/strategies-invalid', message: 'strategies must be a non-empty array' })
    return { ok: false, errors }
  }
  const seen = new Set<string>()
  value['strategies'].forEach((strategy, index) => {
    const path = `package.strategies[${index}]`
    const check = validateContextStrategy(strategy, path)
    errors.push(...check.errors)
    if (isObject(strategy) && nonEmptyString(strategy['id'])) {
      if (seen.has(strategy['id'])) {
        errors.push({ path: `${path}.id`, code: 'package/duplicate-strategy-id', message: `duplicate strategy id: ${strategy['id']}` })
      }
      seen.add(strategy['id'])
    }
  })
  return { ok: errors.length === 0, errors }
}

function packageOfModule(module: unknown): unknown {
  if (!isObject(module)) return module
  if (module['contextStrategyPackage'] !== undefined && module['contextStrategyPackage'] !== null) return module['contextStrategyPackage']
  if (module['default'] !== undefined && module['default'] !== null) return module['default']
  return module
}

function importSpecifier(specifier: string, baseDir: string): string {
  if (
    specifier.startsWith('file:')
    || specifier.startsWith('data:')
    || specifier.startsWith('node:')
  ) return specifier
  if (isAbsolute(specifier) || specifier.startsWith('.')) {
    return pathToFileURL(resolve(baseDir, specifier)).href
  }
  return specifier
}

/**
 * Load one package. Relative paths are resolved from `baseDir`; bare package
 * names use Node's normal resolver. Failures are returned, never thrown.
 */
export async function loadContextStrategyPackage(
  specifier: string,
  options: LoadStrategyPackagesOptions = {},
): Promise<{ readonly ok: true; readonly package: LoadedContextStrategyPackage } | { readonly ok: false; readonly failure: StrategyPackageFailure }> {
  if (!nonEmptyString(specifier)) {
    return { ok: false, failure: failure(specifier, 'invalid-package', 'specifier must be a non-empty string') }
  }
  let imported: unknown
  try {
    imported = await import(importSpecifier(specifier, options.baseDir ?? process.cwd()))
  } catch (error) {
    return { ok: false, failure: failure(specifier, 'import-failed', error instanceof Error ? error.message : String(error)) }
  }
  const candidate = packageOfModule(imported)
  const check = validateContextStrategyPackage(candidate)
  if (!check.ok) {
    const first = check.errors[0]
    const reason: StrategyPackageFailureReason = first?.path.startsWith('manifest')
      ? 'invalid-manifest'
      : first?.path.startsWith('package.strategies') ? 'invalid-strategy' : 'invalid-package'
    return { ok: false, failure: failure(specifier, reason, first ? `${first.path}: ${first.message}` : 'invalid package') }
  }
  const packageValue = candidate as ContextStrategyPackage
  const strategies = packageValue.strategies.map((strategy) => defineContextStrategy(strategy))
  const manifest = Object.freeze({ ...packageValue.manifest })
  return {
    ok: true,
    package: {
      specifier,
      manifest,
      strategies,
    },
  }
}

/** Load all configured packages; one bad package never prevents the others. */
export async function loadContextStrategyPackages(
  specifiers: readonly string[],
  options: LoadStrategyPackagesOptions = {},
): Promise<StrategyPackageLoadResult> {
  const loaded: LoadedContextStrategyPackage[] = []
  const failures: StrategyPackageFailure[] = []
  for (const specifier of specifiers) {
    const result = await loadContextStrategyPackage(specifier, options)
    if (result.ok) loaded.push(result.package)
    else {
      failures.push(result.failure)
      options.onFailure?.(result.failure)
    }
  }
  return { loaded, failures }
}

/**
 * Load and register all packages. Each strategy is registered separately so a
 * duplicate or bad strategy does not prevent the rest of its package.
 */
export async function registerContextStrategyPackages(
  registrar: StrategyRegistrar,
  specifiers: readonly string[],
  options: LoadStrategyPackagesOptions = {},
): Promise<StrategyPackageRegistrationResult> {
  const load = await loadContextStrategyPackages(specifiers, options)
  const registered: { readonly packageId: string; readonly strategyId: string }[] = []
  const failures: StrategyPackageFailure[] = [...load.failures]
  for (const pkg of load.loaded) {
    for (const strategy of pkg.strategies) {
      try {
        registrar.registerStrategy(strategy)
        registered.push({ packageId: pkg.manifest.id, strategyId: strategy.id })
      } catch (error) {
        const issue = failure(pkg.specifier, 'register-failed', error instanceof Error ? error.message : String(error), {
          packageId: pkg.manifest.id,
          strategyId: strategy.id,
        })
        failures.push(issue)
        options.onFailure?.(issue)
      }
    }
  }
  return { loaded: load.loaded, failures, registered }
}
