'use client';

import { useId, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Circle, Eye, EyeOff } from 'lucide-react';
import {
  PASSWORD_POLICY,
  evaluatePasswordConfirmation,
  evaluatePasswordRules,
} from '@freightos/contracts';
import { useAccountLocale } from './i18n';

function formatMessage(template: string, values: Record<string, string | number>) {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));
}

export function passwordFieldError(
  password: string,
  t: ReturnType<typeof useAccountLocale>['t'],
): string {
  if (password.length === 0) return t.passwordErrorRequired;
  const rules = evaluatePasswordRules(password);
  if (!rules.validUnicode) return t.passwordErrorInvalidUnicode;
  if (!rules.minLength) {
    return formatMessage(t.passwordErrorTooShort, {
      count: rules.length,
      missing: PASSWORD_POLICY.minLength - rules.length,
    });
  }
  if (!rules.maxLength) {
    return formatMessage(t.passwordErrorTooLong, { count: rules.length });
  }
  return '';
}

export function passwordConfirmationError(
  password: string,
  confirmation: string,
  t: ReturnType<typeof useAccountLocale>['t'],
): string {
  if (confirmation.length === 0) return t.passwordConfirmationErrorRequired;
  const match = evaluatePasswordConfirmation(password, confirmation);
  if (!match.matches) return t.passwordConfirmationErrorMismatch;
  return '';
}

export interface PasswordFieldProps {
  name: string;
  label: string;
  current?: boolean;
  invalid?: boolean;
  value?: string;
  onValueChange?: (value: string) => void;
  onBlur?: () => void;
  error?: string;
  showRequirements?: boolean;
  compareTo?: string;
  enterKeyHint?: 'next' | 'done' | 'go' | 'send';
  autoComplete?: string;
}

export function PasswordField({
  name,
  label,
  current = false,
  invalid = false,
  value,
  onValueChange,
  onBlur,
  error,
  showRequirements = !current && name === 'password',
  compareTo,
  enterKeyHint,
  autoComplete,
}: PasswordFieldProps) {
  const { t } = useAccountLocale();
  const id = useId();
  const rulesId = id + '-rules';
  const matchId = id + '-match';
  const errorId = id + '-error';
  const toggleWarningId = id + '-toggle-warning';
  const [show, setShow] = useState(false);
  const [internalValue, setInternalValue] = useState('');
  const [touched, setTouched] = useState(false);

  const isControlled = value !== undefined;
  const currentValue = isControlled ? value : internalValue;
  const hasError = Boolean(error);
  const isInvalid = Boolean(invalid || hasError);

  const rules = showRequirements ? evaluatePasswordRules(currentValue) : null;
  const showMatchSection = compareTo !== undefined;
  const match = showMatchSection ? evaluatePasswordConfirmation(compareTo, currentValue) : null;
  const hasTyped = currentValue.length > 0;
  const showMatchError = Boolean(match && match.hasConfirmation && !match.matches);
  const showMatchSuccess = Boolean(match && match.matches);
  const showMatchPending = Boolean(match && !match.hasConfirmation && compareTo !== undefined && (compareTo.length > 0 || touched));

  const describedByIds: string[] = [];
  if (showRequirements) describedByIds.push(rulesId);
  if (showMatchSection && (showMatchSuccess || showMatchError || showMatchPending)) {
    describedByIds.push(matchId);
  }
  if (hasError) describedByIds.push(errorId);

  function handleChange(next: string) {
    if (!isControlled) setInternalValue(next);
    onValueChange?.(next);
  }

  function handleBlur() {
    setTouched(true);
    onBlur?.();
  }

  const minRuleState = !rules
    ? 'neutral'
    : rules.minLength
      ? 'met'
      : touched || invalid
        ? 'error'
        : 'neutral';
  const maxRuleState = !rules
    ? 'neutral'
    : !rules.maxLength
      ? 'error'
      : hasTyped
        ? 'met'
        : 'neutral';

  return (
    <div className="account-password" data-password-state={isInvalid ? 'invalid' : rules?.valid || showMatchSuccess ? 'valid' : 'idle'}>
      <label htmlFor={id}>{label}</label>
      <div className="password-control">
        <input
          id={id}
          name={name}
          type={show ? 'text' : 'password'}
          required
          value={isControlled ? value : undefined}
          onChange={event => handleChange(event.target.value)}
          onBlur={handleBlur}
          aria-invalid={isInvalid ? 'true' : 'false'}
          aria-describedby={describedByIds.length ? describedByIds.join(' ') : undefined}
          // Preserve full Unicode code-point input; never truncate astral characters by UTF-16 maxLength.
          maxLength={current ? PASSWORD_POLICY.currentMaxLength : undefined}
          autoComplete={autoComplete ?? (current ? 'current-password' : 'new-password')}
          enterKeyHint={enterKeyHint}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
        />
        <button
          type="button"
          className="password-toggle"
          aria-label={show ? t.hide : t.show}
          aria-pressed={show}
          aria-controls={id}
          aria-describedby={toggleWarningId}
          onMouseDown={event => event.preventDefault()}
          onClick={() => setShow(previous => !previous)}
        >
          {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
        <span id={toggleWarningId} className="visually-hidden">{t.showPasswordNotice}</span>
      </div>

      {hasError && (
        <p id={errorId} className="field-error" role="alert">
          <AlertCircle size={15} aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}

      {showRequirements && rules && (
        <div id={rulesId} className="password-requirements" data-testid="password-requirements">
          <div className="password-requirements-head">
            <span className="password-requirements-title">{t.passwordRequirementsTitle}</span>
            <span
              className={`password-char-count${!rules.maxLength || !rules.validUnicode ? ' is-error' : rules.valid ? ' is-met' : ''}`}
              data-testid="password-char-count"
            >
              {formatMessage(t.passwordCharCount, { count: rules.length, max: PASSWORD_POLICY.maxLength })}
            </span>
          </div>
          <ul className="password-rule-list">
            <li className={`password-rule is-${minRuleState}`} data-rule="min-length" data-state={minRuleState}>
              <span className="password-rule-icon" aria-hidden="true">
                {minRuleState === 'met' ? <Check size={14} /> : minRuleState === 'error' ? <AlertCircle size={14} /> : <Circle size={14} />}
              </span>
              <span>
                {t.passwordRuleMinLength}
                <span className="visually-hidden">
                  {' — '}
                  {minRuleState === 'met' ? t.passwordRuleMet : t.passwordRulePending}
                </span>
              </span>
            </li>
            <li className={`password-rule is-${maxRuleState}`} data-rule="max-length" data-state={maxRuleState}>
              <span className="password-rule-icon" aria-hidden="true">
                {maxRuleState === 'met' ? <Check size={14} /> : maxRuleState === 'error' ? <AlertCircle size={14} /> : <Circle size={14} />}
              </span>
              <span>
                {t.passwordRuleMaxLength}
                <span className="visually-hidden">
                  {' — '}
                  {maxRuleState === 'met' ? t.passwordRuleMet : maxRuleState === 'error' ? t.passwordRuleExceeded : t.passwordRulePending}
                </span>
              </span>
            </li>
          </ul>
          <p className="password-requirements-note">{t.passwordRuleNoComplexity}</p>
          <span className="visually-hidden" aria-live="polite">
            {!rules.validUnicode
              ? t.passwordErrorInvalidUnicode
              : rules.valid
                ? t.passwordAllRulesMet
                : !rules.maxLength
                  ? formatMessage(t.passwordErrorTooLong, { count: rules.length })
                  : ''}
          </span>
        </div>
      )}

      {showMatchSection && match && (
        <div
          id={matchId}
          className={`password-match-status${showMatchSuccess ? ' is-match' : showMatchError ? ' is-mismatch' : ' is-pending'}`}
          data-testid="password-match-status"
          data-match-state={showMatchSuccess ? 'match' : showMatchError ? 'mismatch' : 'pending'}
          aria-live="polite"
          aria-atomic="true"
        >
          {showMatchSuccess && (
            <>
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>{t.passwordMatchYes}</span>
            </>
          )}
          {showMatchError && (
            <>
              <AlertCircle size={15} aria-hidden="true" />
              <span>{t.passwordMatchNo}</span>
            </>
          )}
          {!showMatchSuccess && !showMatchError && showMatchPending && (
            <>
              <Circle size={14} aria-hidden="true" />
              <span>{t.passwordMatchPending}</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}
