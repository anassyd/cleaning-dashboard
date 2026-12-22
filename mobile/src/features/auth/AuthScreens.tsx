import { forgotPasswordBodySchema, loginBodySchema, registerBodySchema } from '@cpm/shared';
import { Link } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { z } from 'zod';
import { Banner, Button, Screen, Text, TextField } from '@/components/ui';
import { isApiError } from '@/lib/api/api-error';
import { errorMessage } from '@/lib/error-messages';
import { t, useLanguageStore, useT } from '@/lib/i18n';
import { useServices } from '@/lib/services';
import { useSessionStore } from '@/lib/stores';
import { createStyles } from '@/theme/theme';
import { spacing, TOUCH_TARGET } from '@/theme/tokens';
import { AdminAccountError } from './session-manager';

type FieldErrors = Record<string, string | undefined>;

/** The shared schema's message in English; a translated message per field in Arabic. */
function localizedIssue(field: string, message: string): string {
  if (useLanguageStore.getState().language === 'en') return message;
  if (field === 'email') return t('validation.email');
  if (field === 'password') return t('validation.password');
  if (field === 'name') return t('validation.name');
  return t('validation.invalid');
}

/** Field errors from the shared schema (client validation is UX only; the server checks again). */
function fieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    out[key] ??= localizedIssue(key, issue.message);
  }
  return out;
}

/** Server 400 details mapped to the fields (rules/validation.md). */
function serverFieldErrors(error: unknown): FieldErrors {
  if (!isApiError(error)) return {};
  return Object.fromEntries(
    error.details.map((detail) => {
      const key = detail.path.split('.')[0] ?? 'form';
      return [key, localizedIssue(key, detail.message)];
    }),
  );
}

function Brand({ title, subtitle }: { title?: string; subtitle: string }) {
  const { t } = useT();
  const styles = useStyles();
  return (
    <View style={styles.brand}>
      <Text variant="display" accessibilityRole="header" style={styles.brandTitle}>
        {title ?? t('common.appName')}
      </Text>
      <Text variant="body" color="textMuted">
        {subtitle}
      </Text>
    </View>
  );
}

export function LoginScreen() {
  const { t } = useT();
  const styles = useStyles();
  const { session } = useServices();
  const notice = useSessionStore((state) => state.notice);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const busy = submitting;

  const submit = async (): Promise<void> => {
    setFormError(null);
    const parsed = loginBodySchema.safeParse({ email, password });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      await session.login(parsed.data.email, parsed.data.password);
      // The protected routes switch to the app by themselves.
    } catch (error: unknown) {
      if (error instanceof AdminAccountError) setFormError(t('errors.adminAccount'));
      else setFormError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Screen scroll>
      <Brand subtitle={t('auth.signInSubtitle')} />
      <View style={styles.form}>
        {notice === 'expired' ? <Banner tone="warning" title={t('auth.sessionEndedTitle')} message={t('auth.sessionEndedMessage')} /> : null}
        {formError ? <Banner tone="danger" message={formError} testID="login-error" /> : null}
        <TextField
          label={t('auth.email')}
          icon="mail"
          value={email}
          onChangeText={(value) => {
            setEmail(value);
            setErrors((current) => ({ ...current, email: undefined }));
          }}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          error={errors.email}
          editable={!busy}
          testID="login-email"
        />
        <TextField
          label={t('auth.password')}
          icon="lock"
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            setErrors((current) => ({ ...current, password: undefined }));
          }}
          secure
          autoComplete="password"
          textContentType="password"
          error={errors.password}
          editable={!busy}
          onSubmitEditing={() => void submit()}
          testID="login-password"
        />
        <Link href="/forgot-password" style={styles.forgot} accessibilityRole="link">
          <Text variant="label" color="text" style={styles.link}>
            {t('auth.forgotLink')}
          </Text>
        </Link>
        <Button label={t('auth.signIn')} onPress={() => void submit()} loading={submitting} testID="login-submit" />
      </View>
      <View style={styles.bottom}>
        <Text variant="body" color="textMuted">
          {t('auth.noAccount')}
        </Text>
        <Link href="/register" style={styles.inlineLink} accessibilityRole="link" accessibilityLabel={t('auth.signUp')}>
          <Text variant="label" color="text" style={styles.link}>
            {t('auth.signUp')}
          </Text>
        </Link>
      </View>
    </Screen>
  );
}

export function RegisterScreen() {
  const { t } = useT();
  const styles = useStyles();
  const { session } = useServices();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [checkInbox, setCheckInbox] = useState(false);

  const submit = async (): Promise<void> => {
    setFormError(null);
    const parsed = registerBodySchema.safeParse({ name, email, password });
    const next = parsed.success ? {} : fieldErrors(parsed.error);
    if (password !== confirm) next.confirm = t('validation.passwordsMismatch');
    if (!parsed.success || next.confirm) {
      setErrors(next);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const result = await session.register(parsed.data.name, parsed.data.email, parsed.data.password);
      if (result.emailConfirmationRequired) setCheckInbox(true);
    } catch (error: unknown) {
      setErrors(serverFieldErrors(error));
      setFormError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  if (checkInbox) {
    return (
      <Screen>
        <Brand title={t('auth.checkInbox')} subtitle={t('auth.checkInboxSubtitle')} />
        <Link href="/login" style={styles.centerLink}>
          <Text variant="label" color="text" style={styles.link}>
            {t('auth.backToLogin')}
          </Text>
        </Link>
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <Brand title={t('auth.createAccount')} subtitle={t('auth.createSubtitle')} />
      <View style={styles.form}>
        {formError ? <Banner tone="danger" message={formError} testID="register-error" /> : null}
        <TextField label={t('auth.fullName')} icon="person" value={name} onChangeText={setName} autoComplete="name" textContentType="name" error={errors.name} editable={!submitting} />
        <TextField label={t('auth.email')} icon="mail" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" error={errors.email} editable={!submitting} />
        <TextField
          label={t('auth.password')}
          icon="lock"
          value={password}
          onChangeText={setPassword}
          secure
          autoComplete="new-password"
          textContentType="newPassword"
          hint={t('auth.passwordHint')}
          error={errors.password}
          editable={!submitting}
        />
        <TextField label={t('auth.confirmPassword')} icon="lock" value={confirm} onChangeText={setConfirm} secure error={errors.confirm} editable={!submitting} />
        <Button label={t('auth.createAccount')} onPress={() => void submit()} loading={submitting} />
      </View>
      <View style={styles.bottom}>
        <Text variant="body" color="textMuted">
          {t('auth.haveAccount')}
        </Text>
        <Link href="/login" style={styles.inlineLink} accessibilityRole="link" accessibilityLabel={t('auth.signInLink')}>
          <Text variant="label" color="text" style={styles.link}>
            {t('auth.signInLink')}
          </Text>
        </Link>
      </View>
    </Screen>
  );
}

export function ForgotPasswordScreen() {
  const { t } = useT();
  const styles = useStyles();
  const { endpoints } = useServices();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (): Promise<void> => {
    setFormError(null);
    const parsed = forgotPasswordBodySchema.safeParse({ email });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setError(issue ? localizedIssue('email', issue.message) : undefined);
      return;
    }
    setError(undefined);
    setSubmitting(true);
    try {
      // Always the same answer, whether or not the email has an account (no enumeration).
      const { message } = await endpoints.forgotPassword(parsed.data.email);
      setSent(useLanguageStore.getState().language === 'en' ? message : t('auth.resetSent'));
    } catch (failure: unknown) {
      setFormError(errorMessage(failure));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Screen scroll>
      <Brand title={t('auth.forgotTitle')} subtitle={t('auth.forgotSubtitle')} />
      <View style={styles.form}>
        {sent ? <Banner tone="success" title={t('auth.checkEmail')} message={sent} testID="forgot-sent" /> : null}
        {formError ? <Banner tone="danger" message={formError} /> : null}
        <TextField label={t('auth.email')} icon="mail" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" error={error} editable={!submitting} />
        <Button label={t('auth.sendReset')} onPress={() => void submit()} loading={submitting} />
        <Link href="/login" style={styles.centerLink}>
          <Text variant="label" color="text" style={styles.link}>
            {t('auth.backToLogin')}
          </Text>
        </Link>
      </View>
    </Screen>
  );
}

const useStyles = createStyles((colors) =>
  StyleSheet.create({
  brand: { gap: spacing.xs, marginTop: spacing.xxxl, marginBottom: spacing.xl },
  brandTitle: {},
  link: { textDecorationLine: 'underline' },
  form: { gap: spacing.lg },
  forgot: { alignSelf: 'flex-end', paddingVertical: spacing.sm, marginTop: -spacing.sm },
  bottom: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing.xs, marginTop: 'auto', paddingTop: spacing.xl },
  inlineLink: { minHeight: TOUCH_TARGET, paddingVertical: spacing.md },
  centerLink: { alignSelf: 'center', paddingVertical: spacing.md },
}),
);
