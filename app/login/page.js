import LoginForm from "./LoginForm";

// Google sign-in is only offered when the OAuth client is actually configured on this
// deployment; without GOOGLE_CLIENT_ID the route sends people to an error page.
export default function Login() {
  return <LoginForm googleEnabled={Boolean(process.env.GOOGLE_CLIENT_ID)} />;
}
