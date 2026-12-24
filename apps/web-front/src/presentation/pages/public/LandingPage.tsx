'use client';

import {
  FlaskConical,
  KeyRound,
  LockKeyhole,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const FEATURES = [
  {
    icon: KeyRound,
    title: 'Authentification complète',
    text: 'Inscription avec code par email, connexion, mot de passe oublié et récupération de compte.',
  },
  {
    icon: ShieldCheck,
    title: 'Second facteur',
    text: "Code par email (Brevo), ou application d'authentification, obligatoire pour les administrateurs.",
  },
  {
    icon: LockKeyhole,
    title: 'Données protégées',
    text: "Données personnelles chiffrées (AES-256-GCM), mots de passe hachés (Argon2id) et journal d'audit.",
  },
  {
    icon: Users,
    title: "Panel d'administration",
    text: 'Invitation, déblocage et révocation des administrateurs, avec un statut de super administrateur.',
  },
  {
    icon: Smartphone,
    title: 'Web et mobile',
    text: 'Next.js (TanStack) et React Native (Expo), chacun avec son back NestJS, sur une base PostgreSQL commune.',
  },
  {
    icon: FlaskConical,
    title: 'Testé et prêt à déployer',
    text: 'Tests unitaires et de bout en bout (Vitest, playwright), intégration continue, Docker et Traefik.',
  },
];

export function LandingPage() {
  return (
    <div className="flex flex-col justify-center items-center min-h-[80vh] text-center p-4 sm:p-6 gap-6">
      <h1 className="text-3xl sm:text-4xl md:text-5xl font-semibold">
        Bienvenue sur OD Project
      </h1>

      <p className="text-base sm:text-lg text-muted-foreground mb-2">
        Ce projet est une application fullstack open source sous licence MIT,
        fournie sans garantie : vous l'utilisez sous votre seule responsabilité.
      </p>

      <section className="w-full max-w-5xl">
        <h2 className="mb-4 text-2xl font-semibold">Fonctionnalités</h2>
        <ul className="grid gap-4 text-left sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <li key={title}>
              <Card className="h-full">
                <CardHeader>
                  <Icon className="size-6 text-primary" aria-hidden="true" />
                  <CardTitle>
                    <h3>{title}</h3>
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-muted-foreground">
                  {text}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <p className="text-base sm:text-lg text-muted-foreground mb-2">
        Vous êtes dev, lead dev web et/ou mobile ? Aidez-nous à proposer une app
        fullstack sécurisée, et profitez-en. Un discord sera mis à disposition
        pour échanger.
      </p>

      <p className="text-base sm:text-lg text-muted-foreground mb-2">
        Si la communauté veut faire des applications équivalentes dans d'autres
        langages, nous pourrons les fork et les regrouper ici, ou ailleurs.
      </p>
    </div>
  );
}
