// Demo build entry: install the in-browser backend before the app makes its first request.
import './demo/install.js';
import './main';
import { mountDemoBadge } from './demo/badge';

mountDemoBadge();
