/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import CalendarGenerator from './components/CalendarGenerator';
import { Toaster } from 'sonner';

export default function App() {
  return (
    <div className="min-h-screen bg-background text-on-background selection:bg-primary/30">
      <main>
        <CalendarGenerator />
      </main>
      <Toaster theme="dark" position="bottom-right" closeButton />
    </div>
  );
}
