import { createContext, useContext } from 'react';
import type { User } from './types';

/** Người dùng đang đăng nhập (chỉ có giá trị khi đã qua màn hình đăng nhập). */
export const AuthContext = createContext<User | null>(null);

export function useAuth(): User {
  const user = useContext(AuthContext);
  if (!user) throw new Error('useAuth phải dùng bên trong khu vực đã đăng nhập');
  return user;
}
