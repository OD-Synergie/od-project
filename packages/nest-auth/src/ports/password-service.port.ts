export interface PasswordService {
  hash(password: string): Promise<string> | string;
  verify(
    storedHash: string,
    suppliedPassword: string,
  ): Promise<boolean> | boolean;
}
