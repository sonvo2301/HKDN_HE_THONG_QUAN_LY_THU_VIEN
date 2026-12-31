import React from 'react';
import AuthPage from '../components/pages/AuthPage';
import AuthPageMobile from './AuthPageMobile';
import useMediaQuery from '../hooks/useMediaQuery';
import { BREAKPOINTS } from '../constants/libraryConfig';

export default function RegisterPage(props) {
  const isDesktop = useMediaQuery(BREAKPOINTS.DESKTOP_QUERY);
  return isDesktop ? (
    <AuthPage initialMode="register" {...props} />
  ) : (
    <AuthPageMobile initialMode="register" {...props} />
  );
}
