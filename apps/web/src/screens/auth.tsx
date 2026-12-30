'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { useForm, type FieldValues, type Path, type UseFormSetError } from 'react-hook-form';
import Link from 'next/link';
import { useRouter } from '@/lib/navigation';
import { useQueryParams } from '@/hooks/use-query-params';
import { toast } from 'sonner';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  twoFactorCodeSchema,
  type AuthDto,
  type LoginDto,
} from '@memora/shared';
import { Button, Field, Input } from '@/components/ui';
import { ApiError, api, googleSignInUrl, messageOf } from '@/lib/api';
import { useConfig } from '@/lib/queries';
import { useAuth } from '@/stores/auth';

/** Shows server problems next to the field they belong to, or above the form. */
export function showErrors<T extends FieldValues>(error: unknown, setError: UseFormSetError<T>): void {
  if (error instanceof ApiError && error.details.length)
    for (const item of error.details) setError(item.path as Path<T>, { message: item.message });
  else setError('root', { message: messageOf(error) });
}
const FormError = ({ children }: { children?: ReactNode }) =>
  children ? (
    <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
      {children}
    </p>
  ) : null;
const Heading = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="mb-6">
    <h1 className="text-xl font-semibold">{title}</h1>
    <p className="mt-1 text-sm text-muted-foreground">{children}</p>
  </div>
);
const link = 'font-medium text-primary underline-offset-4 hover:underline';

const GoogleLogo = () => (
  <svg viewBox="0 0 48 48" aria-hidden>
    <path
      fill="#EA4335"
      d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.2C12.4 13.7 17.7 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6C44.1 38 46.5 31.8 46.5 24.5z"
    />
    <path
      fill="#FBBC05"
      d="M10.5 28.6c-.5-1.5-.8-3-.8-4.6s.3-3.1.8-4.6l-7.9-6.2C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.9-6.2z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-5 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.2C6.5 42.6 14.6 48 24 48z"
    />
  </svg>
);
function GoogleButton() {
  const { data } = useConfig();
  // Hidden until the server has Google credentials.
  if (!data?.googleSignIn) return null;
  return (
    <>
      <Button variant="outline" className="w-full" onClick={() => window.location.assign(googleSignInUrl)}>
        <GoogleLogo />
        Continue with Google
      </Button>
      <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
        or use email
      </div>
    </>
  );
}
const GOOGLE_ERRORS: Record<string, string> = {
  google_email_exists: 'An account with this email already exists. Sign in with your password.',
  google_unverified: 'Google has not verified this email address.',
};

/** The second step of signing in, after a password or Google. */
function TwoFactorForm({ challenge, onCancel }: { challenge: string; onCancel: (notice?: string) => void }) {
  const signIn = useAuth((state) => state.signIn);
  const [recovery, setRecovery] = useState(false);
  const form = useForm({ resolver: zodResolver(twoFactorCodeSchema), defaultValues: { code: '' } });
  const finish = useMutation({
    mutationFn: ({ code }: { code: string }) => api.post<AuthDto>('/auth/two-factor', { challenge, code }),
    onSuccess: (data) => signIn(data.accessToken, data.user),
    onError: (error) => {
      if (error instanceof ApiError && error.status === 401) onCancel(error.message);
      else showErrors(error, form.setError);
    },
  });
  const { errors } = form.formState;
  return (
    <>
      <Heading title="Enter your code">
        {recovery
          ? 'Enter one of the recovery codes you saved. Each works once.'
          : 'Open your authenticator app and enter the 6-digit code for Memora.'}
      </Heading>
      <form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => finish.mutate(values))}>
        <FormError>{errors.root?.message}</FormError>
        <Field
          key={String(recovery)}
          label={recovery ? 'Recovery code' : 'Authentication code'}
          error={errors.code?.message}
        >
          {(props) => (
            <Input
              {...props}
              autoFocus
              autoComplete="one-time-code"
              inputMode={recovery ? 'text' : 'numeric'}
              className="tracking-widest"
              {...form.register('code')}
            />
          )}
        </Field>
        <Button type="submit" className="w-full" loading={finish.isPending}>
          Sign in
        </Button>
      </form>
      <div className="mt-5 flex justify-between text-sm">
        <button
          type="button"
          className={link}
          onClick={() => {
            form.reset();
            setRecovery(!recovery);
          }}
        >
          {recovery ? 'Use the app instead' : 'Use a recovery code'}
        </button>
        <button type="button" className={link} onClick={() => onCancel()}>
          Back
        </button>
      </div>
    </>
  );
}

export function LoginPage() {
  // Google sign-in comes back here with the challenge in the address.
  const [challenge, setChallenge] = useState(() =>
    new URLSearchParams(window.location.hash.slice(1)).get('challenge'),
  );
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);
  const signIn = useAuth((state) => state.signIn);
  const { data: config } = useConfig();
  const [params] = useQueryParams();
  const googleError = params.get('error');
  const form = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });
  const { errors } = form.formState;
  const login = useMutation({
    mutationFn: (values: { email: string; password: string }) => api.post<LoginDto>('/auth/login', values),
    onSuccess: (data) =>
      'twoFactorChallenge' in data
        ? setChallenge(data.twoFactorChallenge)
        : signIn(data.accessToken, data.user),
    onError: (error) => showErrors(error, form.setError),
  });
  if (challenge)
    return (
      <TwoFactorForm
        challenge={challenge}
        onCancel={(notice) => {
          setChallenge(null);
          form.resetField('password');
          if (notice) form.setError('root', { message: notice });
        }}
      />
    );
  return (
    <>
      <Heading title="Welcome back">Sign in to your memories.</Heading>
      <GoogleButton />
      <form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => login.mutate(values))}>
        <FormError>
          {errors.root?.message ??
            (googleError && (GOOGLE_ERRORS[googleError] ?? 'Google sign-in did not work. Please try again.'))}
        </FormError>
        <Field label="Email" error={errors.email?.message}>
          {(props) => <Input {...props} type="email" autoComplete="email" {...form.register('email')} />}
        </Field>
        <Field label="Password" error={errors.password?.message}>
          {(props) => (
            <Input
              {...props}
              type="password"
              autoComplete="current-password"
              {...form.register('password')}
            />
          )}
        </Field>
        <Button type="submit" className="w-full" loading={login.isPending}>
          Sign in
        </Button>
      </form>
      <div className="mt-5 flex justify-between text-sm">
        <Link className={link} href="/register">
          Create account
        </Link>
        {config?.passwordReset !== false && (
          <Link className={link} href="/forgot-password">
            Forgot password?
          </Link>
        )}
      </div>
    </>
  );
}

export function RegisterPage() {
  const signIn = useAuth((state) => state.signIn);
  const form = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '' },
  });
  const { errors } = form.formState;
  const register = useMutation({
    mutationFn: (values: { name: string; email: string; password: string }) =>
      api.post<AuthDto>('/auth/register', values),
    onSuccess: (data) => signIn(data.accessToken, data.user),
    onError: (error) => showErrors(error, form.setError),
  });
  return (
    <>
      <Heading title="Create your account">Start saving things you want to find again.</Heading>
      <GoogleButton />
      <form
        className="space-y-4"
        noValidate
        onSubmit={form.handleSubmit((values) => register.mutate(values))}
      >
        <FormError>{errors.root?.message}</FormError>
        <Field label="Name" error={errors.name?.message}>
          {(props) => <Input {...props} autoComplete="name" {...form.register('name')} />}
        </Field>
        <Field label="Email" error={errors.email?.message}>
          {(props) => <Input {...props} type="email" autoComplete="email" {...form.register('email')} />}
        </Field>
        <Field
          label="Password"
          error={errors.password?.message}
          hint="At least 10 characters. A few random words work well."
        >
          {(props) => (
            <Input {...props} type="password" autoComplete="new-password" {...form.register('password')} />
          )}
        </Field>
        <Button type="submit" className="w-full" loading={register.isPending}>
          Create account
        </Button>
      </form>
      <p className="mt-5 text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link className={link} href="/login">
          Sign in
        </Link>
      </p>
    </>
  );
}

export function ForgotPasswordPage() {
  const form = useForm({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: '' } });
  const send = useMutation({
    mutationFn: (values: { email: string }) => api.post('/auth/forgot-password', values),
    onError: (error) => showErrors(error, form.setError),
  });
  if (send.isSuccess) {
    return (
      <>
        <Heading title="Check your email">
          If {form.getValues('email')} has an account, a reset link is on its way. It works once and expires
          in 30 minutes.
        </Heading>
        <Link className={link} href="/login">
          Back to sign in
        </Link>
      </>
    );
  }
  return (
    <>
      <Heading title="Reset your password">Enter your email and we will send you a link.</Heading>
      <form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => send.mutate(values))}>
        <FormError>{form.formState.errors.root?.message}</FormError>
        <Field label="Email" error={form.formState.errors.email?.message}>
          {(props) => <Input {...props} type="email" autoComplete="email" {...form.register('email')} />}
        </Field>
        <Button type="submit" className="w-full" loading={send.isPending}>
          Send reset link
        </Button>
      </form>
      <p className="mt-5 text-sm">
        <Link className={link} href="/login">
          Back to sign in
        </Link>
      </p>
    </>
  );
}

const newPasswordSchema = resetPasswordSchema.pick({ password: true });
export function ResetPasswordPage() {
  const router = useRouter();
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '');
  const form = useForm({ resolver: zodResolver(newPasswordSchema), defaultValues: { password: '' } });
  const reset = useMutation({
    mutationFn: ({ password }: { password: string }) => api.post('/auth/reset-password', { token, password }),
    onSuccess: () => {
      useAuth.getState().signOut();
      toast.success('Password changed. Please sign in.');
      router.replace('/login');
    },
    onError: (error) => showErrors(error, form.setError),
  });
  if (!token)
    return (
      <>
        <Heading title="This link is incomplete">
          Open the full link from your email, or ask for a new one.
        </Heading>
        <Link className={link} href="/forgot-password">
          Send a new link
        </Link>
      </>
    );
  return (
    <>
      <Heading title="Choose a new password">You will be signed out on all devices.</Heading>
      <form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => reset.mutate(values))}>
        <FormError>{form.formState.errors.root?.message}</FormError>
        <Field
          label="New password"
          error={form.formState.errors.password?.message}
          hint="At least 10 characters."
        >
          {(props) => (
            <Input {...props} type="password" autoComplete="new-password" {...form.register('password')} />
          )}
        </Field>
        <Button type="submit" className="w-full" loading={reset.isPending}>
          Change password
        </Button>
      </form>
    </>
  );
}
