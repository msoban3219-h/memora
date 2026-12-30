import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import {
  twoFactorCodeSchema,
  type RecoveryCodesDto,
  type TwoFactorSetupDto,
  type UserDto,
} from '@memora/shared';
import { Button, Dialog, Field, Input } from '@/components/ui';
import { ApiError, api, messageOf } from '@/lib/api';
import { useAuth } from '@/stores/auth';

type Step = 'password' | 'scan' | 'codes' | 'disable' | 'replace';
const TITLES: Record<Step, string> = {
  password: 'Confirm your password',
  scan: 'Connect your authenticator app',
  codes: 'Save your recovery codes',
  disable: 'Turn off two-factor authentication?',
  replace: 'Get new recovery codes',
};

export function TwoFactorSettings({ user }: { user: UserDto }) {
  const client = useQueryClient();
  const [step, setStep] = useState<Step | null>(null);
  const [setup, setSetup] = useState<TwoFactorSetupDto | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const setEnabled = (twoFactorEnabled: boolean) => {
    const current = useAuth.getState().user;
    if (current) useAuth.getState().setUser({ ...current, twoFactorEnabled });
  };
  const close = () => {
    setStep(null);
    setSetup(null);
    setCodes([]);
  };
  const begin = useMutation({
    mutationFn: (currentPassword?: string) =>
      api.post<TwoFactorSetupDto>('/users/me/two-factor/setup', { currentPassword }),
    onSuccess: (data) => {
      setSetup(data);
      setStep('scan');
    },
    onError: (error) => {
      if (!user.hasPassword) toast.error(messageOf(error));
    },
  });
  const showCodes = (data: RecoveryCodesDto) => {
    setCodes(data.recoveryCodes);
    setStep('codes');
  };
  const enable = async (code: string) => {
    const data = await api.post<RecoveryCodesDto>('/users/me/two-factor/enable', { code });
    setEnabled(true);
    showCodes(data);
    await client.invalidateQueries({ queryKey: ['sessions'] });
  };
  const replace = async (code: string) =>
    showCodes(await api.post<RecoveryCodesDto>('/users/me/two-factor/recovery-codes', { code }));
  const disable = async (code: string) => {
    await api.post('/users/me/two-factor/disable', { code });
    setEnabled(false);
    close();
    toast.success('Two-factor authentication is off');
  };

  return (
    <>
      {user.twoFactorEnabled ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-auto text-sm font-medium text-primary">On</span>
          <Button variant="outline" size="sm" onClick={() => setStep('replace')}>
            New recovery codes
          </Button>
          <Button variant="outline" size="sm" onClick={() => setStep('disable')}>
            Turn off
          </Button>
        </div>
      ) : (
        <Button
          loading={begin.isPending && step === null}
          onClick={() => (user.hasPassword ? setStep('password') : begin.mutate(undefined))}
        >
          Set up
        </Button>
      )}
      <Dialog
        open={step !== null}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title={step ? TITLES[step] : ''}
      >
        {step === 'password' && (
          <PasswordForm
            loading={begin.isPending}
            error={begin.error}
            onSubmit={(password) => begin.mutate(password)}
          />
        )}
        {step === 'scan' && setup && (
          <div className="space-y-4 text-sm">
            <p>
              Scan this with an authenticator app, such as Google Authenticator, Microsoft Authenticator or
              1Password.
            </p>
            {/* Always dark on white, because many cameras cannot read inverted codes. */}
            <div className="mx-auto w-fit rounded-lg bg-white p-3">
              <QRCodeSVG value={setup.uri} size={176} title="QR code for your authenticator app" />
            </div>
            <p className="text-muted-foreground">
              Cannot scan it? Enter this key in the app:
              <code className="mt-1 block font-mono text-foreground select-all">
                {setup.secret.match(/.{4}/g)?.join(' ')}
              </code>
            </p>
            <CodeForm label="6-digit code from the app" action="Turn on" submit={enable} />
          </div>
        )}
        {step === 'codes' && <RecoveryCodes codes={codes} onDone={close} />}
        {step === 'replace' && (
          <div className="space-y-4 text-sm">
            <p>Your old recovery codes will stop working.</p>
            <CodeForm
              label="Code from your app, or a recovery code"
              action="Get new codes"
              submit={replace}
            />
          </div>
        )}
        {step === 'disable' && (
          <div className="space-y-4 text-sm">
            <p>After this, only your password or Google account protects your memories.</p>
            <CodeForm label="Code from your app, or a recovery code" action="Turn off" submit={disable} />
          </div>
        )}
      </Dialog>
    </>
  );
}

function PasswordForm({
  loading,
  error,
  onSubmit,
}: {
  loading: boolean;
  error: Error | null;
  onSubmit: (password: string) => void;
}) {
  const [password, setPassword] = useState('');
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(password);
      }}
    >
      <Field label="Password" error={error ? messageOf(error) : undefined}>
        {(props) => (
          <Input
            {...props}
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        )}
      </Field>
      <Button type="submit" loading={loading} disabled={!password}>
        Continue
      </Button>
    </form>
  );
}

function CodeForm({
  label,
  action,
  submit,
}: {
  label: string;
  action: string;
  submit: (code: string) => Promise<void>;
}) {
  const form = useForm({ resolver: zodResolver(twoFactorCodeSchema), defaultValues: { code: '' } });
  const send = useMutation({
    mutationFn: ({ code }: { code: string }) => submit(code),
    onError: (error) =>
      form.setError('code', {
        message: error instanceof ApiError ? (error.details[0]?.message ?? error.message) : messageOf(error),
      }),
  });
  return (
    <form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => send.mutate(values))}>
      <Field label={label} error={form.formState.errors.code?.message}>
        {(props) => (
          <Input
            {...props}
            autoFocus
            autoComplete="one-time-code"
            className="tracking-widest"
            {...form.register('code')}
          />
        )}
      </Field>
      <Button type="submit" loading={send.isPending}>
        {action}
      </Button>
    </form>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const text = codes.join('\n');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Codes copied');
    } catch {
      toast.error('Copying is blocked. Select the codes and copy them.');
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([`Memora recovery codes\n\n${text}\n`], { type: 'text/plain' }));
    Object.assign(document.createElement('a'), { href: url, download: 'memora-recovery-codes.txt' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return (
    <div className="space-y-4 text-sm">
      <p>
        If you lose your phone, these are the only way in. Each works once. Keep them somewhere safe, because
        they are not shown again.
      </p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg bg-muted p-4 text-center font-mono">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void copy()}>
          Copy
        </Button>
        <Button variant="outline" onClick={download}>
          Download
        </Button>
        <Button className="ml-auto" onClick={onDone}>
          I saved them
        </Button>
      </div>
    </div>
  );
}
