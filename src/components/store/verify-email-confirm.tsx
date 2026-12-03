import { CheckIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { confirmSignupVerification } from "@/features/auth/actions"
import styles from "./verify-email-confirm.module.css"

/** The emailed link lands here; only the button press uses up the one-time token (a mail scanner opening the link must not). */
export function VerifyEmailConfirm({ token, next }: { token: string; next: string }) {
  return (
    <div className={styles.verifyWrap}>
      <form action={confirmSignupVerification.bind(null, token, next)} className={styles.verifyCard}>
        <h1 className={styles.verifyTitle}>Confirm your email</h1>
        <p className={styles.verifyText}>Press the button to finish creating your account.</p>
        <Button type="submit" size="lg">
          <CheckIcon aria-hidden="true" /> Confirm my email
        </Button>
      </form>
    </div>
  )
}
