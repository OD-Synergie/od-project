'use client';

import React, { useState } from 'react';
import { signup } from '@api/auth.api';
import { useRouter } from 'next/navigation';
import { signupSchema } from '@schemas/auth.schema';
import { Gender } from '@typings/auth';
import { todayParts } from '@od-project/shared';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';

/** Aujourd'hui en `AAAA-MM-JJ` (date UTC, comme le calcul d'âge), pour borner le champ date. */
function todayIso(): string {
  const { year, month, day } = todayParts();
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function SignupForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [gender, setGender] = useState('');
  const [birthdate, setBirthdate] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const result = signupSchema.safeParse({
      email,
      password,
      firstName,
      lastName,
      gender,
      birthdate,
    });

    if (!result.success) {
      const fieldErrors: Record<string, string> = {};

      result.error.issues.forEach((issue) => {
        if (issue.path[0]) {
          fieldErrors[issue.path[0] as string] = issue.message;
        }
      });
      setErrors(fieldErrors);

      return;
    }

    setErrors({});
    setServerError('');
    setIsLoading(true);

    try {
      await signup({
        email,
        password,
        firstName,
        lastName,
        gender: gender as Gender,
        birthdate: result.data.birthdate,
      });

      // Le compte est créé en état non-vérifié : un code à 6 chiffres vient d'être
      // envoyé par mail, on ouvre directement la saisie du code. L'email passe
      // dans le fragment (Next n'a pas de `state` de navigation) : jamais
      // envoyé au serveur, donc absent des journaux d'accès.
      router.push(`/verify-email#email=${encodeURIComponent(email)}`);
    } catch (error: unknown) {
      const userMessage =
        (error as { userMessage?: string })?.userMessage ||
        "Échec de l'inscription. Veuillez réessayer.";
      setServerError(userMessage);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      data-testid="signup-form"
      className="space-y-4"
      noValidate
    >
      {serverError && (
        <Alert variant="destructive" data-testid="signup-error-alert">
          <AlertDescription>{serverError}</AlertDescription>
        </Alert>
      )}
      <div className="space-y-2">
        <Label htmlFor="signup-firstname">Prénom</Label>
        <Input
          id="signup-firstname"
          name="firstName"
          type="text"
          value={firstName}
          onChange={(e) => setFirstName(e.target.value)}
          disabled={isLoading}
          autoComplete="given-name"
          data-testid="signup-firstname-input"
          className={errors.firstName ? 'border-red-500' : ''}
        />
        {errors.firstName && (
          <p className="text-sm text-red-500">{errors.firstName}</p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="signup-lastname">Nom</Label>
        <Input
          id="signup-lastname"
          name="lastName"
          type="text"
          value={lastName}
          onChange={(e) => setLastName(e.target.value)}
          disabled={isLoading}
          autoComplete="family-name"
          data-testid="signup-lastname-input"
          className={errors.lastName ? 'border-red-500' : ''}
        />
        {errors.lastName && (
          <p className="text-sm text-red-500">{errors.lastName}</p>
        )}
      </div>
      <div className="space-y-2" data-testid="signup-gender-control">
        <Label id="signup-gender-label">Sexe</Label>
        <input type="hidden" name="gender" value={gender} />
        <div
          role="group"
          aria-labelledby="signup-gender-label"
          data-testid="signup-gender-select"
          className="flex gap-2"
        >
          <button
            type="button"
            data-value="MALE"
            data-testid="signup-gender-male"
            onClick={() => setGender('MALE')}
            disabled={isLoading}
            className={`flex-1 rounded-md border px-3 py-2 text-sm transition-colors ${gender === 'MALE' ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-transparent hover:bg-accent'}`}
          >
            Homme
          </button>
          <button
            type="button"
            data-value="FEMALE"
            data-testid="signup-gender-female"
            onClick={() => setGender('FEMALE')}
            disabled={isLoading}
            className={`flex-1 rounded-md border px-3 py-2 text-sm transition-colors ${gender === 'FEMALE' ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-transparent hover:bg-accent'}`}
          >
            Femme
          </button>
        </div>
        {errors.gender && (
          <p className="text-sm text-red-500">{errors.gender}</p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="signup-birthdate">Date de naissance</Label>
        <Input
          id="signup-birthdate"
          name="birthdate"
          type="date"
          max={todayIso()}
          value={birthdate}
          onChange={(e) => setBirthdate(e.target.value)}
          disabled={isLoading}
          data-testid="signup-birthdate-input"
          className={errors.birthdate ? 'border-red-500' : ''}
        />
        {errors.birthdate && (
          <p className="text-sm text-red-500">{errors.birthdate}</p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="signup-email">Email</Label>
        <Input
          id="signup-email"
          name="email"
          type="text"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={isLoading}
          autoComplete="email"
          data-testid="signup-email-input"
          className={errors.email ? 'border-red-500' : ''}
        />
        {errors.email && <p className="text-sm text-red-500">{errors.email}</p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="signup-password">Mot de passe</Label>
        <Input
          id="signup-password"
          name="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={isLoading}
          autoComplete="new-password"
          data-testid="signup-password-input"
          className={errors.password ? 'border-red-500' : ''}
        />
        {errors.password && (
          <p className="text-sm text-red-500">{errors.password}</p>
        )}
      </div>
      <Button
        type="submit"
        className="w-full mt-2"
        disabled={isLoading}
        data-testid="signup-submit-button"
      >
        {isLoading ? 'Inscription...' : "S'inscrire"}
      </Button>
    </form>
  );
}
