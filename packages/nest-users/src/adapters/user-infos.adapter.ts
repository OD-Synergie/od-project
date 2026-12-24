import {
  UserInfos as PrismaUserInfos,
  Gender as PrismaGender,
} from '@od-project/db-schema';
import { UserInfos, Gender } from '../entities/user';
import { UserEncryptionAdapter } from './user-encryption.adapter';

export class UserInfosAdapter {
  static toDomain(prismaUserInfos: PrismaUserInfos): UserInfos {
    return {
      userId: prismaUserInfos.userId,
      gender: this.mapGender(prismaUserInfos.gender),
      birthdate: UserEncryptionAdapter.fromEncryptedBirthdate(
        prismaUserInfos.birthdate,
      ),
      rgpdConsent: prismaUserInfos.rgpdConsent,
    };
  }

  /**
   * Données `UserInfos` prêtes à être insérées : chiffre la date de naissance et
   * en dérive le mois en clair. À utiliser PARTOUT où une ligne est créée.
   */
  static toPrismaCreate(input: {
    userId: string;
    gender: Gender;
    birthdate: string;
    rgpdConsent: boolean;
  }) {
    const { birthdate, ...rest } = input;
    return {
      ...rest,
      ...UserEncryptionAdapter.toEncryptedBirthdate(birthdate),
    };
  }

  /** FEMALE, sinon MALE. */
  private static mapGender(prismaGender: PrismaGender): Gender {
    return prismaGender === 'FEMALE' ? Gender.FEMALE : Gender.MALE;
  }
}
