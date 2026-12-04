import {createRoot} from 'react-dom/client'
import AdminUsers from '../../src/AdminUsers'
import '../../src/styles.css'
// Test-only component harness: real UI and API client; Playwright owns HTTP fixtures.
// No identity is invented and no production authentication checks are changed.
createRoot(document.getElementById('root')!).render(<main className="main"><section className="narrow"><p>Fixture UI · sin conexión a cuentas reales</p><AdminUsers/></section></main>)
