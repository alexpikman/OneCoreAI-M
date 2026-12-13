export class OneCoreError extends Error { readonly code: string; constructor(message: string, code: string, options?: ErrorOptions) { super(message, options); this.code = code; this.name = new.target.name; } }
export class ManifestValidationError extends OneCoreError { readonly issues: string[]; constructor(issues: string[]) { super(`Invalid module manifest: ${issues.join('; ')}`, 'MANIFEST_INVALID'); this.issues = issues; } }
export class DependencyError extends OneCoreError { constructor(message: string) { super(message, 'DEPENDENCY_ERROR'); } }
export class BootstrapError extends OneCoreError { constructor(message: string, options?: ErrorOptions) { super(message, 'BOOTSTRAP_ERROR', options); } }
