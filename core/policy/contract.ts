export interface PolicyPrincipal {
  readonly id: string;
  readonly kind: string;
  readonly grants?: readonly string[];
}

export interface PolicyRequest {
  readonly principal: PolicyPrincipal;
  readonly action: string;
  readonly resource: string;
  readonly correlationId?: string;
}

export interface PolicyDecision {
  readonly allowed: boolean;
  readonly reason: string;
  readonly policyId?: string;
}

export interface PolicyEvaluator {
  check(request: PolicyRequest): Promise<PolicyDecision> | PolicyDecision;
}

export class PolicyGate {
  private evaluator: PolicyEvaluator;

  constructor(evaluator?: PolicyEvaluator) {
    this.evaluator = evaluator ?? {
      check: () => ({ allowed: false, reason: 'No policy provider registered' }),
    };
  }

  setEvaluator(evaluator: PolicyEvaluator): void {
    this.evaluator = evaluator;
  }

  async check(request: PolicyRequest): Promise<PolicyDecision> {
    return this.evaluator.check(request);
  }
}
