    /**
     * BIO-VISION LAB ENGINE v2.0
     * Физический движок трассировки лучей Снеллиуса и биомеханики Гельмгольца
     */

    // --- 1. STATE MANAGER & БИОФИЗИЧЕСКИЙ КОНТЕКСТ ---
    class BioStateManager {
      constructor() {
        this.currentModule = 'overview';
        this.modules = new Map();
        this.listeners = new Set();
        // Адаптивный рендеринг: губернатор качества (60–120 FPS)
        this.perf = new PerfGovernor();
        
        // Реактивная биофизическая телеметрия
        this.telemetry = {
          diopters: 58.64,
          lensDiopters: 19.5,
          pupilDiameter: 3.8, // мм
          photoreceptorPotential: -40.0, // мВ
          cgmpConcentration: 4.2, // мкмоль/л
          ganglionSpikeFreq: 45, // Гц
          ambientLux: 350, // люкс
          accommodationDist: 1.5, // метры
          blurCircleMm: 0.02,
          isAutoAccommodation: true,
          manualCiliaryTension: 0.3 // 0..1
        };

        this.history = {
          diopters: new Array(30).fill(58.64),
          pupil: new Array(30).fill(3.8),
          potential: new Array(30).fill(-40.0),
          cgmp: new Array(30).fill(4.2),
          spikes: new Array(30).fill(45)
        };

        // ИЗОЛИРОВАННЫЕ СОСТОЯНИЯ ВКЛАДОК (TAB STATES ISOLATION)
        // У каждой вкладки свой изолированный объект: камера, выбранные органы,
        // позиции плавающих окон и карточек, состояние фокуса и PiP.
        this.tabStates = {
          overview: {
            camera: { pan: { x: 0, y: 0 }, targetPan: { x: 0, y: 0 }, zoom: 1.0, targetZoom: 1.0 },
            selectedOrgan: null,
            focusOrgan: null,
            cardPos: null,          // {x,y} плавающей карточки физиологии
            cardVisible: false,
            pipExpanded: false
          },
          optics: {
            camera: { pan: { x: 0, y: 0 }, targetPan: { x: 0, y: 0 }, zoom: 1.0, targetZoom: 1.0 },
            objectPos: { x: -382, y: 0 },
            isAutoAccommodation: true,
            manualCiliaryTension: 0.3,
            objectType: 'candle',
            selectedOrgan: null,
            focusOrgan: null,
            cardPos: null,
            cardVisible: false,
            pipExpanded: false
          },
          biochem: {
            camera: { pan: { x: 0, y: 0 }, targetPan: { x: 0, y: 0 }, zoom: 1.0, targetZoom: 1.0 },
            photonFlux: 150,
            selectedOrgan: null,
            focusOrgan: null,
            cardPos: null,
            cardVisible: false,
            pipExpanded: false
          },
          retina: {
            camera: { pan: { x: 0, y: 0 }, targetPan: { x: 0, y: 0 }, zoom: 1.0, targetZoom: 1.0 },
            subMode: 'layers',
            isOnCenter: true,
            wavelength: 535,
            selectedOrgan: null,
            focusOrgan: null,
            cardPos: null,
            cardVisible: false,
            pipExpanded: false
          },
          pathways: {
            camera: { pan: { x: 0, y: 0 }, targetPan: { x: 0, y: 0 }, zoom: 1.0, targetZoom: 1.0 },
            subMode: 'pathways',
            hubelAngle: 45,
            autoRotateHubel: false,
            leftStimulusActive: true,
            rightStimulusActive: true,
            selectedOrgan: null,
            focusOrgan: null,
            cardPos: null,
            cardVisible: false,
            pipExpanded: false
          },
          brain3d: {
            camera: { pan: { x: 0, y: 0 }, targetPan: { x: 0, y: 0 }, zoom: 1.0, targetZoom: 1.0 },
            scene: 'impulse',
            autoSpin: true,
            selectedOrgan: null,
            focusOrgan: null,
            cardPos: null,
            cardVisible: false,
            pipExpanded: false
          },
          practicum: {
            camera: { pan: { x: 0, y: 0 }, targetPan: { x: 0, y: 0 }, zoom: 1.0, targetZoom: 1.0 },
            activeExperiment: 1,
            activeTab: 'inventory',
            selectedOrgan: null,
            focusOrgan: null,
            cardPos: null,
            cardVisible: false,
            pipExpanded: false
          }
        };

        this._historyAcc = 0; // детерминированный аккумулятор выборок (анти-мерцание)

        // Focus & Fade Engine — единый контроллер изоляции органа
        this.focus = new FocusTransition();
      }

      registerModule(id, moduleInstance) {
        this.modules.set(id, moduleInstance);
      }

      saveCurrentTabState() {
        const tabId = this.currentModule;
        const ts = this.tabStates[tabId];
        if (!ts) return;

        if (typeof app !== 'undefined' && app && app.camera) {
          ts.camera.pan = { ...app.camera.pan };
          ts.camera.targetPan = { ...app.camera.targetPan };
          ts.camera.zoom = app.camera.zoom;
          ts.camera.targetZoom = app.camera.targetZoom;
        }

        const currentMod = this.modules.get(tabId);
        if (currentMod) {
          if (tabId === 'optics') {
            if (currentMod.objectPos) ts.objectPos = { x: currentMod.objectPos.x, y: currentMod.objectPos.y };
            if (currentMod.objectType) ts.objectType = currentMod.objectType;
            ts.isAutoAccommodation = this.telemetry.isAutoAccommodation;
            ts.manualCiliaryTension = this.telemetry.manualCiliaryTension;
          } else if (tabId === 'biochem') {
            if (currentMod.photonFlux !== undefined) ts.photonFlux = currentMod.photonFlux;
          } else if (tabId === 'retina') {
            if (currentMod.subMode) ts.subMode = currentMod.subMode;
            if (currentMod.isOnCenter !== undefined) ts.isOnCenter = currentMod.isOnCenter;
            if (currentMod.wavelength !== undefined) ts.wavelength = currentMod.wavelength;
          } else if (tabId === 'pathways') {
            if (currentMod.subMode) ts.subMode = currentMod.subMode;
            if (currentMod.hubelAngle !== undefined) ts.hubelAngle = currentMod.hubelAngle;
            if (currentMod.autoRotateHubel !== undefined) ts.autoRotateHubel = currentMod.autoRotateHubel;
            if (currentMod.leftStimulusActive !== undefined) ts.leftStimulusActive = currentMod.leftStimulusActive;
            if (currentMod.rightStimulusActive !== undefined) ts.rightStimulusActive = currentMod.rightStimulusActive;
          } else if (tabId === 'brain3d') {
            if (currentMod.scene) ts.scene = currentMod.scene;
            if (currentMod.autoSpin !== undefined) ts.autoSpin = currentMod.autoSpin;
          } else if (tabId === 'practicum') {
            if (currentMod.activeExperiment !== undefined) ts.activeExperiment = currentMod.activeExperiment;
            if (currentMod.activeTab) ts.activeTab = currentMod.activeTab;
          }
        }

        // Запоминаем статус развёрнутости PiP для текущей вкладки
        const pipMap = {
          optics: 'retina-preview-card',
          biochem: 'module2-oscilloscope',
          retina: 'module3-receptive-card',
          pathways: 'module4-hubel-card',
          brain3d: 'module5-toolbar',
          practicum: 'module6-pip'
        };
        const pipId = pipMap[tabId];
        if (pipId) {
          const pipEl = document.getElementById(pipId);
          if (pipEl) {
            ts.pipExpanded = pipEl.classList.contains('pip-expanded');
          }
        }

        // Сохраняем выбранную карточку физиологии и её позицию (плавающая карточка слева)
        if (typeof app !== 'undefined' && app && app.currentPhysioKey) {
          ts.selectedOrgan = app.currentPhysioKey;
          ts.cardVisible = !!(app.physioCard && app.physioCard.classList.contains('active'));
          if (app.physioCard) {
            ts.cardPos = {
              x: parseFloat(app.physioCard.style.left) || 0,
              y: parseFloat(app.physioCard.style.top) || 0
            };
          }
        } else {
          ts.selectedOrgan = null;
          ts.cardVisible = false;
        }
        // Состояние фокуса (изоляции органа)
        ts.focusOrgan = (typeof app !== 'undefined' && app && app.focus) ? app.focus.focusedId : null;
      }

      restoreTabState(tabId) {
        const ts = this.tabStates[tabId];
        if (!ts) return;

        if (typeof app !== 'undefined' && app && app.camera && ts.camera) {
          app.camera.pan = { ...ts.camera.pan };
          app.camera.targetPan = { ...ts.camera.targetPan };
          app.camera.zoom = ts.camera.zoom;
          app.camera.targetZoom = ts.camera.targetZoom;
        }

        const currentMod = this.modules.get(tabId);
        if (currentMod) {
          if (tabId === 'optics') {
            if (ts.objectPos && currentMod.objectPos && currentMod.objectPos.snap) currentMod.objectPos.snap(ts.objectPos.x, ts.objectPos.y);
            if (ts.objectType) currentMod.objectType = ts.objectType;
            if (ts.isAutoAccommodation !== undefined) this.telemetry.isAutoAccommodation = ts.isAutoAccommodation;
            if (ts.manualCiliaryTension !== undefined) this.telemetry.manualCiliaryTension = ts.manualCiliaryTension;
          } else if (tabId === 'biochem') {
            if (ts.photonFlux !== undefined) { currentMod.photonFlux = ts.photonFlux; currentMod.photonFluxTarget = ts.photonFlux; }
          } else if (tabId === 'retina') {
            if (ts.subMode) currentMod.subMode = ts.subMode;
            if (ts.isOnCenter !== undefined) currentMod.isOnCenter = ts.isOnCenter;
            if (ts.wavelength !== undefined) currentMod.wavelength = ts.wavelength;
          } else if (tabId === 'pathways') {
            if (ts.subMode) currentMod.subMode = ts.subMode;
            if (ts.hubelAngle !== undefined) currentMod.hubelAngle = ts.hubelAngle;
            if (ts.autoRotateHubel !== undefined) currentMod.autoRotateHubel = ts.autoRotateHubel;
            if (ts.leftStimulusActive !== undefined) currentMod.leftStimulusActive = ts.leftStimulusActive;
            if (ts.rightStimulusActive !== undefined) currentMod.rightStimulusActive = ts.rightStimulusActive;
          } else if (tabId === 'brain3d') {
            if (ts.scene) currentMod.scene = ts.scene;
            if (ts.autoSpin !== undefined) currentMod.autoSpin = ts.autoSpin;
          } else if (tabId === 'practicum') {
            if (ts.activeExperiment !== undefined) currentMod.activeExperiment = ts.activeExperiment;
            if (ts.activeTab) currentMod.activeTab = ts.activeTab;
          }
        }

        // Восстанавливаем состояние PiP (развёрнут/свёрнут)
        const pipMap = {
          optics: 'retina-preview-card',
          biochem: 'module2-oscilloscope',
          retina: 'module3-receptive-card',
          pathways: 'module4-hubel-card',
          brain3d: 'module5-toolbar',
          practicum: 'module6-pip'
        };
        const pipId = pipMap[tabId];
        if (pipId) {
          const pipEl = document.getElementById(pipId);
          if (pipEl) {
            pipEl.classList.toggle('pip-expanded', !!ts.pipExpanded);
            const btn = pipEl.querySelector('.pip-expand-btn');
            if (btn) btn.textContent = ts.pipExpanded ? '⤡' : '⤢';
          }
        }

        // Восстанавливаем карточку физиологии этой вкладки (или держим закрытой, если её не было)
        if (typeof app !== 'undefined' && app && app.restorePhysioCardState) {
          app.restorePhysioCardState(ts);
        }
        // Восстанавливаем фокус/изоляцию этой вкладки
        if (typeof app !== 'undefined' && app && app.restoreFocusState) {
          app.restoreFocusState(ts);
        }
      }

      setModule(id) {
        if (!this.modules.has(id)) return;
        if (id === this.currentModule && this.modules.get(id)) return;
        
        // 1. Сохраняем состояние покидаемой вкладки
        this.saveCurrentTabState();

        const prev = this.modules.get(this.currentModule);
        if (prev && typeof prev.onExit === 'function') {
          prev.onExit();
        }

        // 2. Глобальная очистка интерфейса предыдущей вкладки (нулевое просачивание)
        const allFloatingUI = [
          'module1-toolbar', 'retina-preview-card',
          'module2-toolbar', 'module2-oscilloscope',
          'module3-toolbar', 'module3-receptive-card', 'module3-color-card',
          'module4-toolbar', 'module4-hubel-card', 'module4-pathways-card',
          'module5-toolbar',
          'module6-pip'
        ];
        allFloatingUI.forEach(elId => {
          const el = document.getElementById(elId);
          if (el) el.classList.add('hidden');
        });

        // 3. Переключаем вкладку и восстанавливаем её изолированное состояние
        this.currentModule = id;
        this.restoreTabState(id);

        const current = this.modules.get(id);
        if (current && typeof current.onEnter === 'function') {
          current.onEnter();
        }

        this.notify('module-changed', id);
      }

      getCurrentModule() {
        return this.modules.get(this.currentModule);
      }

      subscribe(fn) {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
      }

      notify(event, data) {
        this.listeners.forEach(fn => fn(event, data));
      }

      updateTelemetry(dt) {
        // Плавные переходы фокуса/изоляции органа
        this.focus.update(dt);

        // Зрачковый рефлекс: плавная реакция сфинктера/дилататора на люксы (Вебер-Фехнер)
        const targetPupil = Math.max(1.8, Math.min(7.5, 7.8 - Math.log10(Math.max(1, this.telemetry.ambientLux)) * 1.7));
        this.telemetry.pupilDiameter = damp(this.telemetry.pupilDiameter, targetPupil, 3.8, dt);

        // Расчёт аккомодации
        let targetLensD;
        if (this.telemetry.isAutoAccommodation) {
          // Идеальная аккомодация под текущее расстояние объекта
          const addPower = 1.0 / Math.max(0.12, this.telemetry.accommodationDist);
          targetLensD = Math.min(33.0, 19.1 + addPower * 2.8);
        } else {
          // Ручное натяжение ресничной мышцы (0..1)
          targetLensD = 19.1 + this.telemetry.manualCiliaryTension * 13.9;
        }

        this.telemetry.lensDiopters = damp(this.telemetry.lensDiopters, targetLensD, 4.5, dt);
        this.telemetry.diopters = 43.05 + this.telemetry.lensDiopters - (0.005 / 1.336) * 43.05 * this.telemetry.lensDiopters;

        // Фототрансдукция
        const luxFactor = Math.min(1, this.telemetry.ambientLux / 1200);
        const targetCgmp = 4.8 - luxFactor * 3.6;
        this.telemetry.cgmpConcentration = damp(this.telemetry.cgmpConcentration, targetCgmp, 2.5, dt);

        const targetPotential = -40.0 - luxFactor * 32.0;
        this.telemetry.photoreceptorPotential = damp(this.telemetry.photoreceptorPotential, targetPotential, 3.0, dt);

        const targetSpikes = 20 + luxFactor * 65 + Math.sin(performance.now() * 0.005) * 5;
        this.telemetry.ganglionSpikeFreq = damp(this.telemetry.ganglionSpikeFreq, targetSpikes, 5.0, dt);

        // Детерминированная выборка истории (без Math.random — никакого дрожания спарклайнов)
        this._historyAcc += dt;
        if (this._historyAcc >= 0.125) {
          this._historyAcc = 0;
          this.history.diopters.push(this.telemetry.diopters); this.history.diopters.shift();
          this.history.pupil.push(this.telemetry.pupilDiameter); this.history.pupil.shift();
          this.history.potential.push(this.telemetry.photoreceptorPotential); this.history.potential.shift();
          this.history.cgmp.push(this.telemetry.cgmpConcentration); this.history.cgmp.shift();
          this.history.spikes.push(this.telemetry.ganglionSpikeFreq); this.history.spikes.shift();
        }
      }
    }

    // --- 1c. EASING-УТИЛИТЫ И ПЛАВНЫЙ ШУМ (анти-мерцание) ---
    const easeInOutCubic = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
    const clamp01 = v => Math.max(0, Math.min(1, v));
    const lerp = (a, b, t) => a + (b - a) * t;

    // --- 1d. МАСЛЯНИСТАЯ КИНЕМАТИКА (Exponential Damping & Inertia) + АДАПТИВНОЕ КАЧЕСТВО ---
    // Кадронезависимое сглаживание: current += (target - current) * (1 - Math.exp(-speed * dt))
    const damp = (current, target, speed, dt) => current + (target - current) * (1 - Math.exp(-speed * dt));

    class SmoothValue {
      constructor(value, speed) { this.current = value; this.target = value; this.speed = speed || 12; }
      set(target) { this.target = target; }
      snap(value) { this.current = this.target = value; }
      update(dt) { this.current = damp(this.current, this.target, this.speed, dt); return this.current; }
    }

    // Точка с инерцией: цель следует за пальцем мгновенно (0 задержки на касание),
    // положение догоняет её экспоненциально, после отпускания — плавный выброс с затуханием
    class InertialPoint {
      constructor(x, y, speed, inertia) {
        this.x = x; this.y = y; this.tx = x; this.ty = y;
        this.vx = 0; this.vy = 0;
        this.speed = speed || 26;
        this.inertia = inertia === undefined ? 3.0 : inertia;
        this.dragging = false;
      }
      grab() { this.dragging = true; this.vx = 0; this.vy = 0; }
      release() { this.dragging = false; }
      move(x, y) {
        if (this.dragging) {
          // скорость выброса — по движению цели (пальца/курсора)
          this.vx = (x - this.tx) * 42;
          this.vy = (y - this.ty) * 42;
        }
        this.tx = x; this.ty = y;
      }
      setTarget(x, y) { this.tx = x; this.ty = y; }
      snap(x, y) { this.x = this.tx = x; this.y = this.ty = y; this.vx = 0; this.vy = 0; }
      update(dt) {
        if (!(dt > 0)) return this;
        if (!this.dragging && (this.vx || this.vy)) {
          this.tx += this.vx * dt; this.ty += this.vy * dt;
          const decay = Math.exp(-this.inertia * dt);
          this.vx *= decay; this.vy *= decay;
          if (Math.abs(this.vx) < 1.5) this.vx = 0;
          if (Math.abs(this.vy) < 1.5) this.vy = 0;
        }
        this.x = damp(this.x, this.tx, this.speed, dt);
        this.y = damp(this.y, this.ty, this.speed, dt);
        return this;
      }
    }

    // Адаптивный рендеринг: держит стабильные 60–120 FPS, при просадке мягко снижает эффекты
    class PerfGovernor {
      constructor() {
        this.quality = 1;
        this.fps = 60;
        this._acc = 0;
        this._frames = 0;
        this.dprTier = 2;
      }
      frame(dt) {
        this._acc += dt; this._frames++;
        if (this._acc >= 0.5) {
          this.fps = this._frames / this._acc;
          this._acc = 0; this._frames = 0;
          if (this.fps < 48) this.quality = Math.max(0.45, this.quality - 0.12);
          else if (this.fps > 58) this.quality = Math.min(1, this.quality + 0.07);
          const tier = this.quality > 0.85 ? 2 : (this.quality > 0.6 ? 1.6 : 1.25);
          if (tier !== this.dprTier) { this.dprTier = tier; return true; } // сигнал: пересчитать буфер
        }
        return false;
      }
      scale(n) { return Math.max(1, Math.round(n * (0.55 + 0.45 * this.quality))); }
      shadow(b) { return b * (0.45 + 0.55 * this.quality); }
    }

    // Мобильный профиль производительности: узкий экран или тач-устройство
    const isMobilePerf = () => (window.innerWidth <= 768) || ((navigator.maxTouchPoints || 0) > 1);
    // Пониженная сегментация сфер на мобильных GPU: 128×96 ➔ 64×48
    const sphereGeo = (radius, wSeg, hSeg, ...rest) => {
      if (isMobilePerf() && wSeg >= 96) { wSeg = 64; hSeg = 48; }
      return new THREE.SphereGeometry(radius, wSeg, hSeg, ...rest);
    };

    // Адаптивное разрешение: DPR снижается при просадке FPS (стабильные 60–120 кадров)
    const adaptiveDpr = () => {
      const cap = (typeof app !== 'undefined' && app && app.state && app.state.perf)
        ? (app.state.perf.quality > 0.85 ? 1.75 : (app.state.perf.quality > 0.6 ? 1.6 : 1.25))
        : 1.75;
      const mobileCap = isMobilePerf() ? 1.5 : cap;
      return Math.min(window.devicePixelRatio || 1, mobileCap);
    };

    // Кэшированные спрайты свечения вместо ctx.shadowBlur в горячих циклах.
    // Один раз рисуем радиальный градиент в offscreen-canvas и затем только
    // композитным drawImage добавляем мягкий ореол вокруг частиц/очагов.
    const CanvasFX = (() => {
      const cache = new Map();
      const sprite = (color) => {
        if (cache.has(color)) return cache.get(color);
        const size = 64;
        const cv = document.createElement('canvas');
        cv.width = cv.height = size;
        const g = cv.getContext('2d');
        const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        grd.addColorStop(0, 'rgba(255,255,255,0.95)');
        grd.addColorStop(0.22, color);
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grd;
        g.fillRect(0, 0, size, size);
        cache.set(color, cv);
        return cv;
      };
      const glow = (ctx, x, y, r, color, alpha) => {
        if (!(r > 0) || !(alpha > 0.01)) return;
        const cv = sprite(color);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(1, alpha);
        ctx.drawImage(cv, x - r, y - r, r * 2, r * 2);
        ctx.restore();
      };
      return { glow };
    })();

    // --- 1e. АНАТОМИЧЕСКАЯ ГЕОМЕТРИЯ ГЛАЗА (единая для M0 и M1: рисунок = физика лучей) ---
    // Сечение глаза: свет слева направо, задний полюс (+x) — сетчатка, передний (-x) — роговица.
    const EYE = {
      scleraR: 164, choroidR: 153, retinaR: 149, vitreousR: 146,
      wallA: 150 * Math.PI / 180,                 // задняя стенка: дуга -wallA .. +wallA через 0°
      // Сферы роговицы подобраны так, что кромка купола (y = ±corneaSpanY)
      // точно совпадает с лимбусом склеры: x = -sqrt(scleraR^2 - span^2) = -142
      corneaC1: { x: -96.0, y: 0 }, corneaR1: 94.0,   // воздух -> роговица (апекс -190)
      corneaC2: { x: -90.0, y: 0 }, corneaR2: 88.0,   // роговица -> камерная влага (апекс -178)
      corneaSpanY: 82,                                // кромка купола (стык с лимбом)
      irisRoot: { x: -126, y: 74 },                   // корень радужки у лимба/ресничного тела
      pupilX: -100,                                   // плоскость зрачка (диафрагма)
      lensX: -86, lensHalfH: 38, lensT0: 14, lensT1: 8,
      ciliary: { x: -114, y: 86 },
      fovea: { x: 147, y: 0 },
      disc: { x: 143, y: 24 }
    };
    // Точка ЛИМБА — бесшовный стык склеры и роговицы (лежит на склере)
    const limbusPoint = (side) => ({
      x: EYE.scleraR * Math.cos(EYE.wallA),
      y: side * EYE.scleraR * Math.sin(EYE.wallA)
    });
    // Кромка купола роговицы (передняя поверхность) на уровне corneaSpanY
    const corneaEdge = (side) => ({
      x: EYE.corneaC1.x - Math.sqrt(Math.max(0, EYE.corneaR1 * EYE.corneaR1 - EYE.corneaSpanY * EYE.corneaSpanY)),
      y: side * EYE.corneaSpanY
    });
    // СТРОГОЕ поглощение луча на внутренней поверхности сетчатки:
    // ближайшее прямое пересечение со сферой, луч никогда не проходит сквозь склеру
    const absorbOnRetina = (origin, dir, radius) => {
      const b = 2 * (dir.x * origin.x + dir.y * origin.y);
      const c = origin.x * origin.x + origin.y * origin.y - radius * radius;
      const discr = b * b - 4 * c;
      if (discr < 0) return null;
      const s = Math.sqrt(discr);
      let t = (-b - s) / 2;
      if (!(t > 0.001)) t = (-b + s) / 2;
      if (!(t > 0.001)) return null;
      return { x: origin.x + dir.x * t, y: origin.y + dir.y * t, t };
    };

    // --- 1f. ЖИВОПИСЬ ТКАНЕЙ ГЛАЗА: гладкие кубические Безье, round caps/joins, градиенты ---
    const paint = {
      // Задняя стенка: дуга -wallA .. +wallA через задний полюс (торцы закрываются
      // лимбной манжетой и ресничным телом — без обрубленных концов)
      wallArc(ctx, r) {
        ctx.beginPath();
        ctx.arc(0, 0, r, -EYE.wallA, EYE.wallA);
      },

      pigment(ctx) {
        // Текстура пигментного эпителия (RPE): детерминированные зерна вдоль сосудистой оболочки
        const R = EYE.retinaR + 3.4;
        for (let i = 0; i < 72; i++) {
          const a = -EYE.wallA * 0.96 + (i / 71) * EYE.wallA * 1.92;
          const wob = Math.sin(i * 2.399) * 2.2;
          const x = Math.cos(a) * (R + wob);
          const y = Math.sin(a) * (R + wob);
          const s = 1.0 + (Math.sin(i * 1.7) * 0.5 + 0.5) * 1.7;
          ctx.beginPath();
          ctx.arc(x, y, s, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(251, 146, 60, ${0.09 + 0.11 * (Math.sin(i * 0.9) * 0.5 + 0.5)})`;
          ctx.fill();
        }
      },

      sclera(ctx, isHover) {
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        // Многослойный градиент фиброзного каркаса — объём, а не плоская линия
        this.wallArc(ctx, EYE.scleraR);
        const g = ctx.createRadialGradient(-60, -60, EYE.scleraR - 46, 0, 0, EYE.scleraR + 22);
        g.addColorStop(0, 'rgba(226, 232, 240, 0.18)');
        g.addColorStop(0.5, isHover ? 'rgba(56, 189, 248, 0.85)' : 'rgba(226, 232, 240, 0.62)');
        g.addColorStop(1, 'rgba(100, 116, 139, 0.30)');
        ctx.strokeStyle = g;
        ctx.lineWidth = 14;
        ctx.stroke();

        // Внутренняя кромка слоя — глубина стенки
        this.wallArc(ctx, EYE.scleraR - 6.4);
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.5)';
        ctx.lineWidth = 2;
        ctx.stroke();

        // ЛИМБ: бесшовная манжета «склера → роговица» (закрывает торцы дуг, без дыр)
        [-1, 1].forEach(side => {
          const L = limbusPoint(side);
          const C = corneaEdge(side);
          const lg = ctx.createLinearGradient(L.x, L.y, C.x, C.y);
          lg.addColorStop(0, isHover ? 'rgba(56, 189, 248, 0.92)' : 'rgba(203, 213, 225, 0.8)');
          lg.addColorStop(1, 'rgba(125, 211, 252, 0.62)');
          ctx.beginPath();
          ctx.moveTo(L.x, L.y);
          ctx.quadraticCurveTo((L.x + C.x) / 2 - 5, (L.y + C.y) / 2, C.x, C.y);
          ctx.strokeStyle = lg;
          ctx.lineWidth = 13;
          ctx.stroke();
        });
      },

      choroid(ctx, isHover) {
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        this.wallArc(ctx, EYE.choroidR);
        const g = ctx.createLinearGradient(-EYE.choroidR, -EYE.choroidR, EYE.choroidR, EYE.choroidR);
        g.addColorStop(0, isHover ? '#f43f5e' : 'rgba(190, 24, 93, 0.62)');
        g.addColorStop(0.5, isHover ? '#fb7185' : 'rgba(159, 18, 57, 0.72)');
        g.addColorStop(1, 'rgba(136, 19, 55, 0.5)');
        ctx.strokeStyle = g;
        ctx.lineWidth = 5.5;
        ctx.stroke();
        this.pigment(ctx);
      },

      retina(ctx, isHover) {
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        this.wallArc(ctx, EYE.retinaR);
        const g = ctx.createRadialGradient(0, 0, EYE.retinaR - 12, 0, 0, EYE.retinaR + 12);
        g.addColorStop(0, 'rgba(0, 240, 255, 0.22)');
        g.addColorStop(0.5, isHover ? '#00ff9d' : 'rgba(0, 240, 255, 0.85)');
        g.addColorStop(1, 'rgba(0, 240, 255, 0.16)');
        ctx.strokeStyle = g;
        ctx.lineWidth = 4.5;
        ctx.stroke();

        // Fovea centralis — объёмное жёлтое пятно с бликом
        const fg = ctx.createRadialGradient(EYE.fovea.x - 2, EYE.fovea.y - 2, 1, EYE.fovea.x, EYE.fovea.y, 11);
        fg.addColorStop(0, '#fff7c2');
        fg.addColorStop(0.45, '#fbbf24');
        fg.addColorStop(1, 'rgba(217, 119, 6, 0)');
        ctx.beginPath();
        ctx.arc(EYE.fovea.x, EYE.fovea.y, 11, 0, Math.PI * 2);
        ctx.fillStyle = fg;
        ctx.fill();

        // Диск зрительного нерва (слепое пятно)
        ctx.beginPath();
        ctx.ellipse(EYE.disc.x, EYE.disc.y, 8, 13, -0.25, 0, Math.PI * 2);
        const dg = ctx.createRadialGradient(EYE.disc.x, EYE.disc.y, 1, EYE.disc.x, EYE.disc.y, 13);
        dg.addColorStop(0, 'rgba(251, 191, 36, 0.85)');
        dg.addColorStop(1, 'rgba(244, 63, 94, 0.35)');
        ctx.fillStyle = dg;
        ctx.fill();
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.8)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      },

      vitreous(ctx) {
        // Стекловидное тело — сплошная заливка без «дыр», многослойный радиальный градиент
        const g1 = ctx.createRadialGradient(-30, -10, 10, 0, 0, EYE.vitreousR);
        g1.addColorStop(0, 'rgba(186, 230, 253, 0.10)');
        g1.addColorStop(0.55, 'rgba(0, 240, 255, 0.05)');
        g1.addColorStop(1, 'rgba(15, 23, 42, 0.42)');
        ctx.beginPath();
        ctx.arc(0, 0, EYE.vitreousR, 0, Math.PI * 2);
        ctx.fillStyle = g1;
        ctx.fill();

        // Гиалоидный канал — мягкая кривая
        ctx.beginPath();
        ctx.moveTo(-72, 6);
        ctx.bezierCurveTo(-20, -12, 60, 14, EYE.fovea.x - 6, EYE.fovea.y + 22);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
        ctx.setLineDash([5, 8]);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      },

      cornea(ctx, isHover) {
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        const span = EYE.corneaSpanY;
        const cx1 = EYE.corneaC1.x, R1 = EYE.corneaR1;
        const cx2 = EYE.corneaC2.x, R2 = EYE.corneaR2;
        const a1x = corneaEdge(1).x;      // кромка передней поверхности = лимбус
        const a2x = cx2 - Math.sqrt(Math.max(0, R2 * R2 - span * span));
        const apex1 = cx1 - R1;
        // Истинные дуги окружностей: купол роговицы без «конуса» и стыков
        const t1 = Math.atan2(span, a1x - cx1);
        const t2 = Math.atan2(span, a2x - cx2);

        const dome = new Path2D();
        dome.arc(cx1, 0, R1, t1, Math.PI * 2 - t1);
        dome.lineTo(a2x, -span);
        dome.arc(cx2, 0, R2, Math.PI * 2 - t2, t2, true);
        dome.closePath();

        // Строма: многослойный градиент прозрачной ткани
        const g = ctx.createLinearGradient(apex1, -span, a2x, span);
        g.addColorStop(0, 'rgba(125, 211, 252, 0.10)');
        g.addColorStop(0.5, isHover ? 'rgba(0, 240, 255, 0.24)' : 'rgba(56, 189, 248, 0.17)');
        g.addColorStop(1, 'rgba(14, 116, 144, 0.10)');
        ctx.fillStyle = g;
        ctx.fill(dome);

        // Передняя поверхность (эпителий) — светящийся гладкий контур
        const front = new Path2D();
        front.arc(cx1, 0, R1, t1, Math.PI * 2 - t1);
        ctx.strokeStyle = isHover ? '#00f0ff' : 'rgba(56, 189, 248, 0.9)';
        ctx.lineWidth = 6;
        ctx.stroke(front);

        // Задняя поверхность (эндотелий)
        const back = new Path2D();
        back.arc(cx2, 0, R2, t2, Math.PI * 2 - t2);
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.5)';
        ctx.lineWidth = 2;
        ctx.stroke(back);

        // Объёмный блик роговицы + вторичный
        const hx = apex1 + 10, hy = -span * 0.42;
        const hg = ctx.createRadialGradient(hx, hy, 1, hx, hy, 22);
        hg.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
        hg.addColorStop(0.4, 'rgba(255, 255, 255, 0.26)');
        hg.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.beginPath();
        ctx.ellipse(hx, hy, 18, 9, -0.62, 0, Math.PI * 2);
        ctx.fillStyle = hg;
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(apex1 + 24, span * 0.36, 8, 4, -0.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.fill();
      },

      ciliary(ctx, isHover, alpha, time) {
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        // Ресничное тело: анатомично вплетено в заднюю стенку у лимба
        [-1, 1].forEach(side => {
          const cx = EYE.ciliary.x + alpha * 3.5;
          const cy = side * (EYE.ciliary.y - alpha * 4.5);
          const g = ctx.createRadialGradient(cx - 3, cy - side * 3, 1, cx, cy, 18);
          g.addColorStop(0, isHover ? '#6ee7b7' : 'rgba(52, 211, 153, 0.95)');
          g.addColorStop(0.55, isHover ? '#00ff9d' : 'rgba(16, 185, 129, 0.85)');
          g.addColorStop(1, 'rgba(6, 95, 70, 0.5)');
          ctx.beginPath();
          ctx.ellipse(cx, cy, 15 + alpha * 3, 10 + alpha * 2.5, side * 0.32, 0, Math.PI * 2);
          ctx.fillStyle = g;
          ctx.fill();

          // Внутренняя борозда тела: тонкие концентрические штрихи,
          // подчёркивающие объём, но не образующие «пальцы»
          [-3.5, 0, 3.5].forEach(off => {
            ctx.beginPath();
            ctx.ellipse(cx + 2.5, cy + off * side, 7.5, 3.4, side * 0.32, -1.1, 1.1);
            ctx.strokeStyle = 'rgba(6, 78, 59, 0.55)';
            ctx.lineWidth = 1.2;
            ctx.stroke();
          });
          ctx.beginPath();
          ctx.ellipse(cx + 1.5, cy - side * 1.5, 7, 3.6, side * 0.32, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(16, 185, 129, 0.28)';
          ctx.fill();
        });

        // ВОЛОКНА ЦИННОВОЙ СВЯЗКИ: ~70 нитей от цилиарных отростков строго
        // к экватору хрусталика. В покое натянуты, при аккомодации провисают.
        const FIBERS = 35; // на каждую сторону = 70 всего
        const slack = alpha * 6.5;
        const tension = 1 - alpha * 0.55;
        [-1, 1].forEach(side => {
          for (let k = 0; k < FIBERS; k++) {
            const t = k / (FIBERS - 1);
            // Начало — вдоль дуги цилиарного тела, конец — вдоль экватора
            const sx = EYE.ciliary.x + 3 + t * 13;
            const sy = side * (EYE.ciliary.y - 11 - Math.sin(t * Math.PI) * 4);
            const ex = EYE.lensX - 2 + Math.sin(t * Math.PI) * 5;
            const ey = side * (EYE.lensHalfH - 3 + t * 3);
            const sway = Math.sin((time || 0) * 2.2 + k * 0.62 + side) * (0.5 + slack * 0.4);
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.bezierCurveTo(
              sx + (ex - sx) * 0.35 + sway, sy + (ey - sy) * 0.3 + side * slack * 0.9,
              sx + (ex - sx) * 0.7 - sway, sy + (ey - sy) * 0.72 + side * slack * 1.1,
              ex, ey
            );
            ctx.strokeStyle = `rgba(167, 243, 208, ${0.07 + 0.16 * tension})`;
            ctx.lineWidth = 0.45 + tension * 0.25;
            ctx.stroke();
          }
        });
      },


      // ПЕРЕДНЯЯ И ЗАДНЯЯ КАМЕРЫ + ТОК ВОДЯНИСТОЙ ВЛАГИ
      chambers(ctx, isHover, time, pupilPx) {
        const span = EYE.corneaSpanY;
        const R2 = EYE.corneaR2, cx2 = EYE.corneaC2.x;
        const a2x = cx2 - Math.sqrt(Math.max(0, R2 * R2 - span * span));
        const t = time || 0;
        const pr = Math.max(12, Math.min(38, pupilPx || 22));
        const rootX = EYE.irisRoot.x, rootY = EYE.irisRoot.y;

        // --- Передняя камера (между задней поверхностью роговицы и радужкой) ---
        const ant = new Path2D();
        ant.moveTo(a2x, -span);
        const ang = Math.atan2(-span, a2x - cx2);
        ant.arc(cx2, 0, R2, ang, -ang, true);
        ant.lineTo(rootX + 4, rootY);
        ant.quadraticCurveTo(rootX + 2, pr * 0.9, EYE.pupilX, pr);
        ant.lineTo(EYE.pupilX, -pr);
        ant.quadraticCurveTo(rootX + 2, -pr * 0.9, rootX + 4, -rootY);
        ant.closePath();
        ctx.fillStyle = isHover ? 'rgba(0, 240, 255, 0.14)' : 'rgba(125, 211, 252, 0.07)';
        ctx.fill(ant);

        // --- Задняя камера (щель между радужкой и хрусталиком) ---
        [-1, 1].forEach(side => {
          const post = new Path2D();
          post.moveTo(rootX + 3, side * rootY);
          post.quadraticCurveTo(EYE.lensX - 22, side * (rootY - 16), EYE.lensX - 4, side * (EYE.lensHalfH - 6));
          post.lineTo(EYE.pupilX + 2, side * pr);
          post.quadraticCurveTo(EYE.pupilX + 6, side * (pr + 12), rootX + 3, side * (rootY - 4));
          post.closePath();
          ctx.fillStyle = isHover ? 'rgba(0, 240, 255, 0.12)' : 'rgba(56, 189, 248, 0.07)';
          ctx.fill(post);
        });

        // --- Анимированный ток влаги: отростки ➔ задняя камера ➔ зрачок ➔
        //     передняя камера ➔ угол ➔ шлеммов канал ---
        const flow = [
          { x: EYE.ciliary.x - 2, y: -EYE.ciliary.y + 8 },
          { x: EYE.lensX - 24, y: -46 },
          { x: EYE.pupilX - 2, y: -pr * 0.5 },
          { x: rootX - 6, y: -pr - 8 },
          { x: -129, y: -58 },
          { x: -139, y: -74 },
          { x: -146, y: -79 }
        ];
        const N = 7;
        for (let p = 0; p < N; p++) {
          const u = (((t * 0.22 + p / N) % 1) + 1) % 1; // t может быть < 0 на старте
          const f = u * (flow.length - 1);
          const i0 = Math.floor(f), i1 = Math.min(flow.length - 1, i0 + 1);
          const k = f - i0;
          const fx = flow[i0].x + (flow[i1].x - flow[i0].x) * k;
          const fy = flow[i0].y + (flow[i1].y - flow[i0].y) * k;
          [-1, 1].forEach(side => {
            ctx.beginPath();
            ctx.arc(fx, -side * fy, 1.7, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(0, 240, 255, ' + (0.15 + 0.55 * Math.sin(u * Math.PI)) + ')';
            ctx.fill();
          });
        }
      },

      // УГОЛ ПЕРЕДНЕЙ КАМЕРЫ: трабекулярная сеть + шлеммов канал
      angle(ctx, isHover, time) {
        const span = EYE.corneaSpanY;
        const x0 = -EYE.scleraR * Math.sin(EYE.wallA) - 2;
        const x1 = -EYE.scleraR * Math.cos(EYE.wallA) + 4;
        [-1, 1].forEach(side => {
          const y = side * span;
          // Трабекулярная сеть — веер коротких перекладин
          ctx.save();
          ctx.translate(-143, y * 0.94);
          ctx.rotate(side * 0.5);
          for (let i = 0; i < 6; i++) {
            ctx.beginPath();
            ctx.moveTo(i * 2.4, -6);
            ctx.lineTo(i * 2.4 + 1.2, 6);
            ctx.strokeStyle = isHover ? 'rgba(0, 240, 255, 0.9)' : 'rgba(94, 234, 212, 0.55)';
            ctx.lineWidth = 1.1;
            ctx.stroke();
          }
          ctx.restore();
          // Шлеммов канал — овальная полость у лимба
          ctx.beginPath();
          ctx.ellipse(-146, side * (span - 5), 7.5, 3.2, side * -0.42, 0, Math.PI * 2);
          ctx.fillStyle = isHover ? 'rgba(0, 240, 255, 0.5)' : 'rgba(56, 189, 248, 0.26)';
          ctx.fill();
          ctx.strokeStyle = isHover ? '#00f0ff' : 'rgba(125, 211, 252, 0.65)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        });
        // Мягкая подсветка при наведении
        if (isHover) {
          ctx.beginPath();
          ctx.arc(-145, 0, 30, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(0, 240, 255, 0.05)';
          ctx.fill();
        }
      },

      iris(ctx, isHover, pr) {
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        // Радужка органично вплетена между корнем (лимб/ресничное тело) и краем зрачка
        [-1, 1].forEach(side => {
          const root = { x: EYE.irisRoot.x, y: side * EYE.irisRoot.y };
          const margin = { x: EYE.pupilX, y: side * pr };
          const path = new Path2D();
          path.moveTo(root.x, root.y);
          path.bezierCurveTo(root.x + 9, root.y - side * 12, margin.x - 16, margin.y + side * 16, margin.x, margin.y);
          path.bezierCurveTo(margin.x - 8, margin.y + side * 24, root.x - 12, root.y + side * 16, root.x - 7, root.y + side * 7);
          path.closePath();

          const g = ctx.createLinearGradient(root.x, root.y, margin.x, margin.y);
          g.addColorStop(0, isHover ? 'rgba(0, 240, 255, 0.85)' : 'rgba(8, 145, 178, 0.92)');
          g.addColorStop(0.55, isHover ? 'rgba(34, 211, 238, 0.8)' : 'rgba(14, 116, 144, 0.9)');
          g.addColorStop(1, 'rgba(12, 74, 110, 0.95)');
          ctx.fillStyle = g;
          ctx.fill(path);

          // Радиальные волокна сфинктера/дилататора — пигментная текстура
          ctx.save();
          ctx.clip(path);
          for (let k = 1; k <= 9; k++) {
            const t = k / 10;
            const x0 = root.x + (margin.x - root.x) * t;
            const y0 = root.y + (margin.y - root.y) * t;
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.quadraticCurveTo(x0 + 7, (root.y + margin.y) / 2 * (1 - t * 0.2), margin.x - 3, margin.y * (0.55 + 0.45 * t));
            ctx.strokeStyle = `rgba(165, 243, 252, ${0.08 + 0.11 * ((k * 0.37) % 1)})`;
            ctx.lineWidth = 1.1;
            ctx.stroke();
          }
          // Зрачковая кайма (ruff) — тёмное уплотнение у края зрачка
          ctx.beginPath();
          ctx.moveTo(margin.x - 5, margin.y - side * 2);
          ctx.bezierCurveTo(margin.x - 8, margin.y + side * 10, root.x - 10, root.y + side * 12, root.x - 6, root.y + side * 5);
          ctx.strokeStyle = 'rgba(2, 6, 23, 0.72)';
          ctx.lineWidth = 3.2;
          ctx.stroke();
          ctx.restore();
        });
      },

      lens(ctx, isHover, alpha) {
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        const a = Math.max(0, Math.min(1, alpha));
        const halfT = (EYE.lensT0 + EYE.lensT1 * a) / 2;
        const hy = EYE.lensHalfH + a * 2;
        const lx = EYE.lensX;

        // Двояковыпуклая форма — только гладкие кубические кривые (без стыков эллипсов)
        const body = new Path2D();
        body.moveTo(lx, -hy);
        body.bezierCurveTo(lx - halfT * 1.5, -hy * 0.58, lx - halfT * 1.5, hy * 0.58, lx, hy);
        body.bezierCurveTo(lx + halfT * 1.5, hy * 0.58, lx + halfT * 1.5, -hy * 0.58, lx, -hy);
        body.closePath();

        // Ядро, кортикальное вещество, капсула — многослойный градиент
        const core = ctx.createRadialGradient(lx - 2, -4, 1, lx, 0, hy);
        core.addColorStop(0, isHover ? 'rgba(0, 240, 255, 0.8)' : 'rgba(224, 242, 254, 0.78)');
        core.addColorStop(0.45, 'rgba(125, 211, 252, 0.42)');
        core.addColorStop(0.8, 'rgba(56, 189, 248, 0.26)');
        core.addColorStop(1, 'rgba(14, 116, 144, 0.18)');
        ctx.fillStyle = core;
        ctx.fill(body);

        ctx.strokeStyle = isHover ? '#00f0ff' : 'rgba(240, 249, 255, 0.75)';
        ctx.lineWidth = 1.8;
        ctx.stroke(body);

        // Волокна/швы хрусталика
        ctx.save();
        ctx.clip(body);
        for (let k = -3; k <= 3; k++) {
          ctx.beginPath();
          ctx.moveTo(lx - halfT * 1.2, k * 8);
          ctx.quadraticCurveTo(lx, k * 5.5, lx + halfT * 1.2, k * 8);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        ctx.restore();

        // Объёмный блик на передней поверхности
        const hx = lx - halfT * 0.9, hyy = -hy * 0.45;
        const hg = ctx.createRadialGradient(hx, hyy, 0.5, hx, hyy, 12);
        hg.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
        hg.addColorStop(0.35, 'rgba(255, 255, 255, 0.25)');
        hg.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.beginPath();
        ctx.ellipse(hx, hyy, 10, 5, -0.5, 0, Math.PI * 2);
        ctx.fillStyle = hg;
        ctx.fill();
      }
    };

    // Гладкий синусоидальный шум вместо Math.random() — никакого эпилептического мерцания
    class SmoothNoise {
      constructor(seed) { this.seed = seed * 12.9898; }
      at(t) {
        return Math.sin(t * 1.7 + this.seed) * 0.5
             + Math.sin(t * 0.9 + this.seed * 1.31) * 0.32
             + Math.sin(t * 2.83 + this.seed * 0.71) * 0.18;
      }
    }

    // --- 1d. FOCUS & FADE ENGINE (плавная изоляция органа) ---
    class FocusTransition {
      constructor() {
        this.layers = new Map(); // layerId -> {alpha, from, to, t0, dur}
        this.mode = 'all';       // 'all' | 'focus' | 'restore'
        this.focusedId = null;
        this.timer = 0;
        this.staggerMs = 60;     // задержка между слоями при возврате
        this.fadeMs = 450;       // длительность затухания/проявления
      }

      registerLayers(ids) {
        ids.forEach(id => {
          if (!this.layers.has(id)) this.layers.set(id, { alpha: 1, from: 1, to: 1, t0: -1e9, dur: 1 });
        });
      }

      // Изоляция: keepId остаётся, остальные слои плавно гаснут (alpha 1 -> 0, 450 мс)
      focusOn(keepId, orderIds) {
        this.mode = 'focus';
        this.focusedId = keepId;
        this.timer = 0;
        this.registerLayers(orderIds);
        orderIds.forEach(id => {
          const L = this.layers.get(id);
          L.from = L.alpha;
          L.to = (id === keepId) ? 1 : 0;
          L.t0 = this.timer;
          L.dur = this.fadeMs;
        });
      }

      // Возврат: послойное проявление с задержкой 60 мс (наслоение)
      restore(orderIds) {
        this.mode = 'restore';
        this.focusedId = null;
        this.timer = 0;
        this.registerLayers(orderIds);
        orderIds.forEach((id, idx) => {
          const L = this.layers.get(id);
          L.from = L.alpha;
          L.to = 1;
          L.t0 = this.timer + idx * this.staggerMs;
          L.dur = this.fadeMs;
        });
      }

      // Мгновенная установка без анимации (восстановление при возврате во вкладку)
      jumpTo(focusedId, orderIds) {
        this.registerLayers(orderIds);
        if (!focusedId) {
          this.mode = 'all';
          orderIds.forEach(id => { const L = this.layers.get(id); L.alpha = L.from = L.to = 1; });
          return;
        }
        this.mode = 'focus';
        this.focusedId = focusedId;
        orderIds.forEach(id => {
          const L = this.layers.get(id);
          L.alpha = L.from = L.to = (id === focusedId) ? 1 : 0;
        });
      }

      update(dt) {
        this.timer += dt * 1000;
        this.layers.forEach(L => {
          const t = clamp01((this.timer - L.t0) / L.dur);
          L.alpha = L.from + (L.to - L.from) * easeInOutCubic(t);
        });
      }

      alphaOf(id) {
        const L = this.layers.get(id);
        return L ? L.alpha : 1;
      }

      isLayerActive(id) { return this.alphaOf(id) > 0.15; }
      isTransitioning() {
        let busy = false;
        this.layers.forEach(L => { if (Math.abs(L.alpha - L.to) > 0.01) busy = true; });
        return busy;
      }
      get orderComplete() { return !this.isTransitioning(); }
    }

    // --- 1e. 4-ФАЗНАЯ БИОХИМИЧЕСКАЯ ЧАСТИЦА (рождение→транспорт→взаимодействие→затухание) ---
    class BioParticle {
      constructor(cfg) {
        this.cfg = cfg; // {src, ctrl, dst, type, baseColor, activeColor, radius, speed}
        this.noise = new SmoothNoise(Math.random() * 100);
        this.time = 0;
        this.reset(true);
      }

      reset(first) {
        const c = this.cfg;
        // Лёгкий детерминированный разлёт точек Безье для естественности
        const j = (n) => this.noise.at((this.time || 0) + n * 1.7) * (c.spread || 0);
        this.src  = { x: c.src.x + j(1),  y: c.src.y + j(2) };
        this.ctrl = { x: c.ctrl.x + j(3), y: c.ctrl.y + j(4) };
        this.dst  = { x: c.dst.x + j(5),  y: c.dst.y + j(6) };
        this.phase = 'birth';
        this.time = 0;
        this.t = 0;           // прогресс транспорта по Безье (0..1)
        this.scale = 0.2;
        this.alpha = 0;
        this.glow = 1;
        this.colorMix = 0;    // 0: базовый цвет, 1: активированный
        this.pos = { ...this.src };
        this.waveEmitted = false;
      }

      // Фаза 2: точка на кубической кривой Безье
      bezierAt(t) {
        const u = 1 - t;
        return {
          x: u*u*u*this.src.x + 3*u*u*t*this.ctrl.x + 3*u*t*t*this.ctrl.x + t*t*t*this.dst.x,
          y: u*u*u*this.src.y + 3*u*u*t*this.ctrl.y + 3*u*t*t*this.dst.y + t*t*t*this.dst.y
        };
      }

      update(dt, world) {
        const c = this.cfg;
        this.time += dt;
        switch (this.phase) {
          case 'birth': { // 1. Фаза рождения: scale 0.2 -> 1, мягкое свечение у источника
            this.time = Math.min(this.time + dt, 0.4);
            const k = easeOutCubic(clamp01(this.time / 0.4));
            this.scale = lerp(0.2, 1, k);
            this.alpha = k;
            this.glow = 1;
            this.pos = { ...this.src };
            if (this.time >= 0.4) { this.phase = 'transport'; this.time = 0; }
            break;
          }
          case 'transport': { // 2. Фаза транспорта: свечение гаснет, движение по Безье
            const dur = c.transportDur || 2.2;
            this.t = Math.min(1, this.t + dt / dur);
            this.pos = this.bezierAt(easeInOutCubic(this.t));
            this.glow = Math.max(0, 1 - this.t * 3.2); // спавн-свечение затухает после выхода от источника
            this.alpha = 1;
            this.scale = 1;
            if (this.t >= 1) { this.phase = 'interaction'; this.time = 0; }
            break;
          }
          case 'interaction': { // 3. Фаза взаимодействия: волна поглощения, цвет -> активированный
            const dur = c.interactDur || 0.5;
            const k = clamp01(this.time / dur);
            this.time += dt;
            this.colorMix = easeInOutCubic(k);
            this.scale = 1 + Math.sin(k * Math.PI) * 0.28; // пульс поглощения
            if (!this.waveEmitted && world && world.emitWave) {
              world.emitWave(this.dst.x, this.dst.y, c.activeColor);
              if (c.onInteract) c.onInteract(world, this);
              this.waveEmitted = true;
            }
            if (k >= 1) { this.phase = 'decay'; this.time = 0; }
            break;
          }
          case 'decay': { // 4. Фаза затухания: мягкое растворение
            const dur = c.decayDur || 0.7;
            const k = easeInOutCubic(clamp01(this.time / dur));
            this.time += dt;
            this.alpha = 1 - k;
            this.scale = 1 - k * 0.35;
            if (k >= 1) this.reset(false);
            break;
          }
        }
      }

      render(ctx) {
        const c = this.cfg;
        if (this.alpha <= 0.01) return;
        const r = c.radius * this.scale;
        // Интерполяция базового -> активного цвета
        const mix = (a, b, t) => Math.round(a + (b - a) * t);
        const col = `rgba(${mix(c.baseColor[0], c.activeColor[0], this.colorMix)},${mix(c.baseColor[1], c.activeColor[1], this.colorMix)},${mix(c.baseColor[2], c.activeColor[2], this.colorMix)},${this.alpha})`;
        ctx.beginPath();
        ctx.arc(this.pos.x, this.pos.y, r, 0, Math.PI * 2);
        ctx.fillStyle = col;
        // Мягкое свечение — заранее отрисованный спрайт, без shadowBlur.
        if (this.glow > 0.03) {
          CanvasFX.glow(ctx, this.pos.x, this.pos.y, r * 2.4,
            `rgb(${c.baseColor[0]},${c.baseColor[1]},${c.baseColor[2]})`,
            this.glow * this.alpha * 0.55);
        }
        ctx.fill();
      }
    }

    // Хелпер HiDPI-подгонки мини-канвасов: сетка и шрифты автоматически
    // масштабируются под размер окна (в т.ч. развёрнутый PiP 4:3)
    function fitCanvas(cvs, baseW, baseH) {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      const cssW = cvs.clientWidth || baseW;
      const cssH = cvs.clientHeight || baseH;
      const w = Math.round(cssW * dpr), h = Math.round(cssH * dpr);
      if (cvs.width !== w || cvs.height !== h) { cvs.width = w; cvs.height = h; }
      const ctx = cvs.getContext('2d');
      // Коэффициент масштабирования относительно базового размера макета
      const s = Math.min(w / baseW, h / baseH);
      return { ctx, w, h, s, dpr };
    }

    // --- 1f. БЕСШОВНЫЕ СТЫКИ: линии/лучи с градиентным затуханием у контуров фигур ---
    const SeamHelpers = {
      // Обрезает кубический Безье так, чтобы линия начиналась/заканчивалась
      // строго на контуре фигуры (radius — радиус стыка у точки), и рисует
      // её с плавным затуханием альфы на концах — без «наложенных прямоугольников».
      strokeSeamCurve(ctx, p0, p1, p2, p3, color, opts = {}) {
        const trimStart = opts.trimStart || 0;   // доля кривой, срезаемая у начала (контур фигуры)
        const trimEnd = opts.trimEnd || 0;       // доля кривой, срезаемая у конца
        const steps = opts.steps || 28;
        const fade = opts.fade !== undefined ? opts.fade : 0.22; // доля затухания на концах
        const t0 = trimStart, t1 = 1 - trimEnd;
        if (t1 <= t0) return;

        const bez = t => {
          const u = 1 - t;
          return {
            x: u*u*u*p0.x + 3*u*u*t*p1.x + 3*u*t*t*p2.x + t*t*t*p3.x,
            y: u*u*u*p0.y + 3*u*u*t*p1.y + 3*u*t*t*p2.y + t*t*t*p3.y
          };
        };

        // Рисуем сегментами с плавной альфой на концах (easeInOutCubic)
        const seg = 22;
        ctx.lineWidth = opts.width || 2;
        ctx.lineCap = 'round';
        for (let i = 0; i < seg; i++) {
          const a = t0 + (t1 - t0) * (i / seg);
          const b = t0 + (t1 - t0) * ((i + 1) / seg);
          const pa = bez(a), pb = bez(b);
          const uPos = (i + 0.5) / seg; // позиция вдоль обрезанной кривой
          let alpha = 1;
          if (uPos < fade) alpha = easeInOutCubic(uPos / fade);
          else if (uPos > 1 - fade) alpha = easeInOutCubic((1 - uPos) / fade);
          const aMin = opts.minAlpha !== undefined ? opts.minAlpha : 0.12;
          ctx.strokeStyle = `rgba(${color[0]},${color[1]},${color[2]},${Math.max(aMin, alpha) * (opts.alpha || 1)})`;
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.stroke();
        }
      },

      // Прямая линия с затуханием у обоих стыков (для аксонов и лучей)
      strokeSeamLine(ctx, a, b, color, opts = {}) {
        this.strokeSeamCurve(ctx, a,
          { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 },
          { x: a.x + (b.x - a.x) * 2 / 3, y: a.y + (b.y - a.y) * 2 / 3 },
          b, color, opts);
      }
    };

    // --- 2. БАЗОВЫЙ ИНТЕРФЕЙС МОДУЛЯ ---
    class BaseVisualModule {
      constructor(state) {
        this.state = state;
      }
      onEnter() {}
      onExit() {}
      update(dt) {}
      render(ctx, camera) {}
      handlePointerDown(pt, e) { return false; }
      handlePointerMove(pt, e) { return false; }
      handlePointerUp(pt, e) { return false; }
      getTheoryContent() { return ''; }

      // --- Focus & Fade Engine: список анатомических слоёв модуля (порядок = порядок проявления) ---
      getLayers() { return []; }
      // Альфа слоя с учётом текущего фокуса (1 = виден, 0 = погашен)
      layerAlpha(id) {
        return (this.state && this.state.focus) ? this.state.focus.alphaOf(id) : 1;
      }
      // Безопасная отрисовка слоя с альфой и clip-ограничением
      drawLayer(ctx, id, fn, clipPath) {
        const a = this.layerAlpha(id);
        if (a <= 0.004) return;
        ctx.save();
        if (clipPath) { ctx.beginPath(); clipPath(ctx); ctx.clip(); }
        ctx.globalAlpha = a;
        fn(ctx);
        ctx.restore();
      }

      // --- Точные геометрические хитбоксы (pixel-perfect) ---
      // Офскрин-контекст для isPointInPath / isPointInStroke в мировых координатах (CTM = identity)
      _hitCtx() {
        if (!this.__hitCanvas) {
          this.__hitCanvas = document.createElement('canvas');
          this.__hitCanvas.width = 1; this.__hitCanvas.height = 1;
          this.__hitCtx2d = this.__hitCanvas.getContext('2d');
        }
        return this.__hitCtx2d;
      }
      // Попадание в замкнутую объёмную фигуру (хрусталик, радужка, ресничное тело, нерв)
      fillHit(path, x, y) {
        const c = this._hitCtx(); if (!c) return false;
        c.setTransform(1, 0, 0, 1, 0, 0);
        return c.isPointInPath(path, x, y);
      }
      // Попадание в тонкий дугообразный/полый контур (склера, сосудистая, сетчатка, роговица, связка)
      strokeHit(path, x, y, width) {
        const c = this._hitCtx(); if (!c) return false;
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.lineWidth = width;
        c.lineCap = 'round'; c.lineJoin = 'round';
        return c.isPointInStroke(path, x, y);
      }
    }

    // --- 3. МОДУЛЬ 0: ОБЗОР АНАТОМИИ ГЛАЗНОГО ЯБЛОКА ---
    class EyeballOverviewModule extends BaseVisualModule {
      onEnter() {
        ['module1-toolbar', 'retina-preview-card', 'module2-toolbar', 'module2-oscilloscope', 'module3-toolbar', 'module3-receptive-card', 'module3-color-card'].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.classList.add('hidden');
        });
      }
      constructor(state) {
        super(state);
        this.time = 0;
        this.hoveredPart = null;
        this.isDraggingLight = false;
        // Маслянистая инерция источника света: цель мгновенна, положение догоняет
        // её экспоненциально, после отпускания — плавный выброс с затуханием
        this.lightPos = new InertialPoint(-440, -70, 26, 2.8);
        this.lightSource = { x: -440, y: -70 };
        // Плавное сглаживание кривизны хрусталика (alpha аккомодации 0..1)
        this.lensT = new SmoothValue(0, 7);

        this.actionPotentials = [];
        for (let i = 0; i < 24; i++) {
          this.actionPotentials.push({
            progress: Math.random(),
            speed: 0.35 + Math.random() * 0.45,
            lane: (Math.random() - 0.5) * 16,
            brightness: 0.5 + Math.random() * 0.5
          });
        }

        this.photons = [];
        for (let i = 0; i < 35; i++) {
          this.photons.push({
            t: Math.random(),
            speed: 0.8 + Math.random() * 0.5,
            spread: (Math.random() - 0.5) * 22
          });
        }
      }

      update(dt) {
        this.time += dt;

        // Инерция источника света (экспоненциальное сглаживание + выброс после отпускания)
        this.lightPos.update(dt);
        this.lightSource.x = this.lightPos.x;
        this.lightSource.y = this.lightPos.y;

        // Маслянистая кривизна хрусталика: без ступенек при резком движении ползунка
        const alphaLens = Math.max(0, Math.min(1.0, (this.state.telemetry.lensDiopters - 19.1) / 13.9));
        this.lensT.set(alphaLens);
        this.lensT.update(dt);

        // Остановка спавна/движения частиц после полного затухания слоёв (Focus & Fade)
        const nerveA = this.layerAlpha('opticNerve');
        const raysA = this.layerAlpha('rays');
        if (nerveA > 0.02) {
          const spikeMultiplier = this.state.telemetry.ganglionSpikeFreq / 40;
          this.actionPotentials.forEach(p => {
            p.progress += dt * p.speed * spikeMultiplier * nerveA;
            if (p.progress > 1) p.progress = 0;
          });
        }
        if (raysA > 0.02) {
          this.photons.forEach(ph => {
            ph.t += dt * ph.speed * raysA;
            if (ph.t > 1) ph.t = 0;
          });
        }
      }

      // Порядок анатомических слоёв для Focus & Fade Engine (порядок проявления при возврате)
      getLayers() {
        return ['sclera', 'choroid', 'retina', 'vitreous', 'opticNerve', 'ciliary', 'iris', 'lens', 'cornea', 'rays'];
      }

      // Центры органов для плавного приближения камеры при фокусе
      getFocusCenter(key) {
        const map = {
          sclera: { x: 100, y: -70 }, choroid: { x: 95, y: -50 }, retina: { x: 110, y: -20 },
          vitreous: { x: 20, y: 0 }, opticNerve: { x: 260, y: 55 }, ciliary: { x: EYE.ciliary.x, y: EYE.ciliary.y },
          iris: { x: -108, y: 0 }, lens: { x: EYE.lensX, y: 0 }, cornea: { x: -155, y: 0 },
          light_source: { x: this.lightSource.x, y: this.lightSource.y }
        };
        return map[key] || { x: 0, y: 0 };
      }

      render(ctx, camera) {
        ctx.save();
        // Органичные контуры: только скруглённые капы и соединения
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        // Z-order: лучи и фотоны рисуются ПОД хрусталиком/роговицей (destination-over слои),
        // поэтому стыки «линия-фигура» бесшовные и не выглядят наложенным прямоугольником.
        this.drawLayer(ctx, 'opticNerve', c => this.renderOpticNerve(c));
        this.drawLayer(ctx, 'sclera', c => this.renderSclera(c));
        this.drawLayer(ctx, 'choroid', c => this.renderChoroid(c));
        this.drawLayer(ctx, 'retina', c => this.renderRetina(c));
        this.drawLayer(ctx, 'vitreous', c => this.renderVitreous(c));
        this.drawLayer(ctx, 'chambers', c => this.renderChambers(c));
        this.drawLayer(ctx, 'rays', c => this.renderLightRays(c));
        this.drawLayer(ctx, 'ciliary', c => this.renderCiliaryApparatus(c));
        this.drawLayer(ctx, 'iris', c => this.renderIris(c));
        this.drawLayer(ctx, 'lens', c => this.renderLens(c));
        this.drawLayer(ctx, 'cornea', c => this.renderCornea(c));
        this.drawLayer(ctx, 'angle', c => this.renderAngle(c));
        ctx.restore();
      }

      renderOpticNerve(ctx) {
        const startX = 145, startY = 18, endX = 400, endY = 85;
        ctx.beginPath();
        ctx.moveTo(startX, startY - 26);
        ctx.bezierCurveTo(startX + 80, startY - 15, startX + 160, startY + 20, endX, endY - 22);
        ctx.lineTo(endX, endY + 22);
        ctx.bezierCurveTo(startX + 160, startY + 60, startX + 80, startY + 25, startX, startY + 26);
        ctx.closePath();

        const nerveGrad = ctx.createLinearGradient(startX, startY, endX, endY);
        nerveGrad.addColorStop(0, 'rgba(168, 85, 247, 0.25)');
        nerveGrad.addColorStop(1, 'rgba(126, 34, 206, 0.05)');
        ctx.fillStyle = nerveGrad;
        ctx.fill();
        ctx.strokeStyle = 'rgba(168, 85, 247, 0.4)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.beginPath();
        for (let j = -3; j <= 3; j++) {
          const off = j * 5;
          ctx.moveTo(startX, startY + off);
          ctx.bezierCurveTo(startX + 90, startY + off * 0.8 + 10, startX + 180, startY + off * 0.6 + 40, endX, endY + off);
        }
        ctx.strokeStyle = 'rgba(216, 180, 254, 0.15)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(startX - 10, startY);
        ctx.bezierCurveTo(startX + 80, startY + 12, startX + 170, startY + 45, endX, endY);
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.7)';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        this.actionPotentials.forEach(p => {
          const t = p.progress;
          const p0 = { x: startX, y: startY + p.lane };
          const p1 = { x: startX + 100, y: startY + 15 + p.lane * 0.8 };
          const p2 = { x: startX + 200, y: startY + 50 + p.lane * 0.5 };
          const p3 = { x: endX, y: endY + p.lane };
          const cx = Math.pow(1-t, 3)*p0.x + 3*Math.pow(1-t, 2)*t*p1.x + 3*(1-t)*Math.pow(t, 2)*p2.x + Math.pow(t, 3)*p3.x;
          const cy = Math.pow(1-t, 3)*p0.y + 3*Math.pow(1-t, 2)*t*p1.y + 3*(1-t)*Math.pow(t, 2)*p2.y + Math.pow(t, 3)*p3.y;

          ctx.beginPath();
          ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(168, 85, 247, ${p.brightness})`;
          ctx.fill();
          });
      }

      renderSclera(ctx) {
        paint.sclera(ctx, this.hoveredPart === 'sclera');
      }

      renderChoroid(ctx) {
        paint.choroid(ctx, this.hoveredPart === 'choroid');
      }

      renderRetina(ctx) {
        paint.retina(ctx, this.hoveredPart === 'retina');
      }

      renderVitreous(ctx) {
        paint.vitreous(ctx);
      }

      renderCiliaryApparatus(ctx) {
        // Ресничное тело с отростками и волокна цинновой связки с динамическим натяжением
        paint.ciliary(ctx, this.hoveredPart === 'ciliary', this.lensT.current, this.time);
      }

      renderIris(ctx) {
        const pr = Math.max(12, Math.min(38, this.state.telemetry.pupilDiameter * 4.5));
        paint.iris(ctx, this.hoveredPart === 'iris', pr);
      }

      renderLens(ctx) {
        // Двояковыпуклый хрусталик: гладкие Безье, слоистые градиенты и объёмный блик
        paint.lens(ctx, this.hoveredPart === 'lens', this.lensT.current);
      }

      renderChambers(ctx) {
        // Передняя/задняя камеры и анимированный ток водянистой влаги
        const pr = Math.max(12, Math.min(38, this.state.telemetry.pupilDiameter * 4.5));
        paint.chambers(ctx, this.hoveredPart === 'chambers', this.time, pr);
      }

      renderAngle(ctx) {
        // Трабекулярная сеть и шлеммов канал в углу передней камеры
        paint.angle(ctx, this.hoveredPart === 'angle', this.time);
      }

      renderCornea(ctx) {
        // Купол роговицы с бесшовным лимбом, двухслойной стромой и объёмным бликом
        paint.cornea(ctx, this.hoveredPart === 'cornea');
      }

      renderLightRays(ctx) {
        const lx = this.lightSource.x, ly = this.lightSource.y;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Источник света: многослойное объёмное свечение
        const glow = ctx.createRadialGradient(lx, ly, 1, lx, ly, 30);
        glow.addColorStop(0, 'rgba(0, 240, 255, 0.85)');
        glow.addColorStop(0.35, 'rgba(0, 240, 255, 0.26)');
        glow.addColorStop(1, 'rgba(0, 240, 255, 0)');
        ctx.beginPath();
        ctx.arc(lx, ly, 30, 0, Math.PI * 2);
        ctx.fillStyle = glow;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(lx, ly, 9, 0, Math.PI * 2);
        ctx.fillStyle = '#00f0ff';
        ctx.fill();

        const pr = Math.max(10, Math.min(34, this.state.telemetry.pupilDiameter * 4.4));
        const focusX = 118;
        const focalShiftY = (ly * 0.08) * (58.6 / this.state.telemetry.diopters);
        const focusPoint = { x: focusX, y: -focalShiftY };
        // ВНУТРЕННЯЯ поверхность сетчатки: здесь свет строго поглощается (не пробивает склеру)
        const Rret = EYE.retinaR - 2;

        const hits = [];
        [-1, -0.5, 0, 0.5, 1].forEach(frac => {
          const tgt = { x: EYE.pupilX, y: frac * pr * 0.92 };

          // Входящий сегмент (воздух) — плавная кривая к плоскости зрачка
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.quadraticCurveTo((lx + tgt.x) / 2, (ly + tgt.y) / 2 - 5, tgt.x, tgt.y);
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
          ctx.lineWidth = 1.7;
          ctx.stroke();

          // Преломлённый луч: точное пересечение со сферой сетчатки, путь обрывается в нём
          const dx = focusPoint.x - tgt.x, dy = focusPoint.y - tgt.y;
          const len = Math.hypot(dx, dy) || 1;
          const dir = { x: dx / len, y: dy / len };
          const hit = absorbOnRetina(tgt, dir, Rret) || { x: tgt.x + dir.x * 180, y: tgt.y + dir.y * 180 };
          hits.push(hit);

          const rg = ctx.createLinearGradient(tgt.x, tgt.y, hit.x, hit.y);
          rg.addColorStop(0, 'rgba(0, 240, 255, 0.7)');
          rg.addColorStop(1, 'rgba(0, 255, 157, 0.85)');
          ctx.beginPath();
          ctx.moveTo(tgt.x, tgt.y);
          ctx.lineTo(hit.x, hit.y);
          ctx.strokeStyle = rg;
          ctx.lineWidth = 1.8;
          ctx.stroke();

          // Светящееся пятно поглощения в точке падения на сетчатку
          const sg = ctx.createRadialGradient(hit.x, hit.y, 0.5, hit.x, hit.y, 11);
          sg.addColorStop(0, 'rgba(187, 255, 214, 0.95)');
          sg.addColorStop(0.4, 'rgba(0, 255, 157, 0.5)');
          sg.addColorStop(1, 'rgba(0, 255, 157, 0)');
          ctx.beginPath();
          ctx.arc(hit.x, hit.y, 11, 0, Math.PI * 2);
          ctx.fillStyle = sg;
          ctx.fill();
        });

        // Фокусное пятно (или размытый эллипс светорассеяния) с пульсацией фоторецепторов
        const ys = hits.map(h => h.y);
        const spread = Math.max(...ys) - Math.min(...ys);
        const cy = ys.reduce((a, b) => a + b, 0) / ys.length;
        const cx = hits.reduce((a, b) => a + b.x, 0) / hits.length;
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.6);
        const sharp = spread < 8;
        const spotG = ctx.createRadialGradient(cx, cy, 1, cx, cy, sharp ? 16 : 28);
        spotG.addColorStop(0, `rgba(255, 255, 220, ${0.45 + 0.3 * pulse})`);
        spotG.addColorStop(0.4, sharp ? `rgba(0, 255, 157, ${0.32 + 0.2 * pulse})` : `rgba(251, 191, 36, ${0.20 + 0.14 * pulse})`);
        spotG.addColorStop(1, 'rgba(0, 255, 157, 0)');
        ctx.beginPath();
        ctx.ellipse(cx, cy, sharp ? 8 : 11 + spread * 0.22, sharp ? 8 : 10 + spread * 0.3, 0, 0, Math.PI * 2);
        ctx.fillStyle = spotG;
        ctx.fill();

        // Пульсирующие фоторецепторы в зоне падения света (по внутренней поверхности сетчатки)
        const a0 = Math.atan2(ys[0], hits[0].x);
        const a1 = Math.atan2(ys[ys.length - 1], hits[hits.length - 1].x);
        const aMin = Math.min(a0, a1) - 0.06, aMax = Math.max(a0, a1) + 0.06;
        const count = this.state.perf ? this.state.perf.scale(16) : 16;
        for (let i = 0; i <= count; i++) {
          const a = aMin + (aMax - aMin) * (i / count);
          const rr = Rret - 3.5;
          const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
          const ph = 0.5 + 0.5 * Math.sin(this.time * 3.1 + i * 0.7);
          ctx.beginPath();
          ctx.arc(px, py, 1.6 + ph * 1.4, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(0, 255, 157, ${0.25 + 0.45 * ph})`;
          ctx.fill();
        }

        // Фотоны, летящие вдоль лучей (фаза 1 — к зрачку, фаза 2 — к сетчатке)
        this.photons.forEach(ph => {
          let px, py;
          if (ph.t < 0.5) {
            const u = ph.t * 2;
            px = lx + (EYE.pupilX - lx) * u;
            py = ly + (0 - ly) * u + ph.spread * (1 - u);
          } else {
            const u = (ph.t - 0.5) * 2;
            px = EYE.pupilX + (cx - EYE.pupilX) * u;
            py = 0 + (cy - 0) * u;
          }
          ctx.beginPath();
          ctx.arc(px, py, 1.8, 0, Math.PI * 2);
          ctx.fillStyle = '#fff';
          ctx.fill();
        });
      }

      hitTest(worldPt) {
        const x = worldPt.x, y = worldPt.y;
        // Световой источник (ручка перетаскивания) — отдельно, без Path2D
        if (Math.hypot(x - this.lightSource.x, y - this.lightSource.y) < 28) return 'light_source';

        // Угол передней камеры: трабекулярная сеть и шлеммов канал у лимба
        if (Math.hypot(Math.abs(y) - EYE.corneaSpanY + 4, x + 144) < 15) return 'angle';

        // Камеры глаза (передняя и задняя) — между роговицей, радужкой и хрусталиком
        if (x > -172 && x < -92 && Math.abs(y) < EYE.corneaSpanY - 4) return 'chambers';

        const P = Math.PI;
        const alpha = Math.max(0, Math.min(1, this.lensT.current));
        // Приоритет: передние структуры сверху (cornea → lens → iris → ciliary → retina → choroid → sclera → nerve)

        // Роговица — гладкий купол Безье (isPointInStroke по реальному контуру)
        const span = EYE.corneaSpanY;
        const a1x = corneaEdge(1).x;
        const apex1 = EYE.corneaC1.x - EYE.corneaR1;
        const cornea = new Path2D();
        cornea.moveTo(a1x, span);
        cornea.bezierCurveTo(a1x - 18, span * 0.72, apex1 - 2, span * 0.4, apex1, 0);
        cornea.bezierCurveTo(apex1 - 2, -span * 0.4, a1x - 18, -span * 0.72, a1x, -span);
        if (this.strokeHit(cornea, x, y, 12)) return 'cornea';

        // Хрусталик — двояковыпуклая фигура из кубических кривых
        const halfT = (EYE.lensT0 + EYE.lensT1 * alpha) / 2;
        const hy = EYE.lensHalfH + alpha * 2;
        const lx = EYE.lensX;
        const lens = new Path2D();
        lens.moveTo(lx, -hy);
        lens.bezierCurveTo(lx - halfT * 1.5, -hy * 0.58, lx - halfT * 1.5, hy * 0.58, lx, hy);
        lens.bezierCurveTo(lx + halfT * 1.5, hy * 0.58, lx + halfT * 1.5, -hy * 0.58, lx, -hy);
        lens.closePath();
        if (this.fillHit(lens, x, y)) return 'lens';

        // Радужка — сомкнутые кривые от корня к краю зрачка
        const pr = Math.max(12, Math.min(38, this.state.telemetry.pupilDiameter * 4.5));
        const iris = new Path2D();
        [-1, 1].forEach(side => {
          const root = { x: EYE.irisRoot.x, y: side * EYE.irisRoot.y };
          const margin = { x: EYE.pupilX, y: side * pr };
          iris.moveTo(root.x, root.y);
          iris.bezierCurveTo(root.x + 9, root.y - side * 12, margin.x - 16, margin.y + side * 16, margin.x, margin.y);
          iris.bezierCurveTo(margin.x - 8, margin.y + side * 24, root.x - 12, root.y + side * 16, root.x - 7, root.y + side * 7);
          iris.closePath();
        });
        if (this.fillHit(iris, x, y)) return 'iris';

        // Ресничное тело (объёмное) + волокна цинновой связки
        const ciliaryBody = new Path2D();
        [-1, 1].forEach(side => {
          ciliaryBody.ellipse(EYE.ciliary.x + alpha * 3.5, side * (EYE.ciliary.y - alpha * 4.5), 15 + alpha * 3, 10 + alpha * 2.5, side * 0.32, 0, P * 2);
        });
        if (this.fillHit(ciliaryBody, x, y)) return 'ciliary';
        const zonule = new Path2D();
        [-1, 1].forEach(side => {
          for (let k = -3; k <= 3; k++) {
            const sx = EYE.ciliary.x + 8 + k * 2.6;
            const sy = side * (EYE.ciliary.y - 10 - Math.abs(k) * 0.8);
            const ex = EYE.lensX - 2 + k * 1.2;
            const ey = side * (EYE.lensHalfH - 3 + Math.abs(k) * 1.1);
            zonule.moveTo(sx, sy);
            zonule.quadraticCurveTo((sx + ex) / 2, (sy + ey) / 2 + side * alpha * 5, ex, ey);
          }
        });
        if (this.strokeHit(zonule, x, y, 8)) return 'ciliary';

        // Сетчатка — тонкая дуга (isPointInStroke)
        const retina = new Path2D();
        retina.arc(0, 0, EYE.retinaR, -EYE.wallA, EYE.wallA);
        if (this.strokeHit(retina, x, y, 10)) return 'retina';

        // Сосудистая оболочка — тонкая дуга
        const choroid = new Path2D();
        choroid.arc(0, 0, EYE.choroidR, -EYE.wallA, EYE.wallA);
        if (this.strokeHit(choroid, x, y, 11)) return 'choroid';

        // Склера — толстая дуга (isPointInStroke)
        const sclera = new Path2D();
        sclera.arc(0, 0, EYE.scleraR, -EYE.wallA, EYE.wallA);
        if (this.strokeHit(sclera, x, y, 20)) return 'sclera';

        // Зрительный нерв — объёмная лента по кривым Безье
        const nerve = new Path2D();
        const startX = 145, startY = 18, endX = 400, endY = 85;
        nerve.moveTo(startX, startY - 26);
        nerve.bezierCurveTo(startX + 80, startY - 15, startX + 160, startY + 20, endX, endY - 22);
        nerve.lineTo(endX, endY + 22);
        nerve.bezierCurveTo(startX + 160, startY + 60, startX + 80, startY + 25, startX, startY + 26);
        if (this.fillHit(nerve, x, y)) return 'opticNerve';

        return null;
      }

      handlePointerDown(pt, e) {
        const hit = this.hitTest(pt);
        if (hit === 'light_source') {
          // Мгновенный отклик на касание: захват без задержки, движение — маслянистое
          this.isDraggingLight = true;
          this.lightPos.grab();
          return true;
        }
        if (hit && hit !== 'light_source') {
          app.openIsolation(hit);
          return true;
        }
        return false;
      }

      handlePointerMove(pt, e) {
        if (this.isDraggingLight) {
          const tx = Math.max(-640, Math.min(-215, pt.x));
          const ty = Math.max(-250, Math.min(250, pt.y));
          this.lightPos.move(tx, ty);
          const distToEye = Math.hypot(this.lightPos.tx - (-180), this.lightPos.ty);
          this.state.telemetry.accommodationDist = Math.max(0.2, Number((distToEye / 200).toFixed(1)));
          return true;
        }

        const hit = this.hitTest(pt);
        if (hit !== this.hoveredPart) {
          this.hoveredPart = hit;
          this.updateTooltip(hit, e);
          // Плавный курсор: pointer строго над тканью органа
          if (e && e.target && e.target.style) e.target.style.cursor = (hit && hit !== 'light_source') ? 'pointer' : (hit === 'light_source' ? 'grab' : 'default');
        }
        return false;
      }

      handlePointerUp(pt, e) {
        if (this.isDraggingLight) {
          this.isDraggingLight = false;
          this.lightPos.release();
          return true;
        }
        return false;
      }

      updateTooltip(hit, e) {
        const tt = document.getElementById('anatomy-tooltip');
        if (!hit || hit === 'light_source') {
          tt.classList.remove('visible');
          return;
        }

        const data = {
          cornea: { title: 'Роговица (Cornea)', latin: 'Tunica fibrosa oculi • Pars anterior', note: 'n = 1.376 • Сила: +43.05 D • R = 7.8 мм' },
          lens: { title: 'Хрусталик (Lens crystallina)', latin: 'Lens biconvexa elastica', note: 'n = 1.386–1.406 • Сила: +19 D до +33 D' },
          iris: { title: 'Радужная оболочка (Iris)', latin: 'Pars iridica uveae', note: 'Диафрагма глаза • M. sphincter & dilatator' },
          ciliary: { title: 'Цилиарное тело (Corpus ciliare)', latin: 'Musculus ciliaris & Processus ciliares', note: 'Продукция камерной влаги и аккомодация' },
          retina: { title: 'Сетчатка (Retina)', latin: 'Stratum nervosum • 10 слоев', note: '120 млн палочек • 6-7 млн колбочек • Fovea' },
          sclera: { title: 'Склера (Sclera)', latin: 'Tunica fibrosa oculi • Pars posterior', note: 'Защитный каркас • Тургор ~15-22 мм рт. ст.' }
        }[hit];

        if (data && e) {
          document.getElementById('tooltip-title').textContent = data.title;
          document.getElementById('tooltip-latin').textContent = data.latin;
          document.getElementById('tooltip-note').textContent = data.note;
          tt.style.left = e.clientX + 'px';
          tt.style.top = e.clientY + 'px';
          tt.classList.add('visible');
        }
      }

      getTheoryContent() {
        return `
          <h3>👁️ Биофизическая модель глаза Гульстранда</h3>
          <p>Оптическая система глаза человека состоит из четырёх основных преломляющих сред: роговицы, водянистой влаги передней камеры, хрусталика и стекловидного тела.</p>
          <div class="formula-badge">D_total = D_cornea + D_lens - (d / n) · D_cornea · D_lens</div>
          <p><strong>Роговица</strong> обеспечивает около 70-75% всей рефракции глаза (~43 дптр) благодаря перепаду показателя преломления на границе воздух (n=1.000) / роговица (n=1.376).</p>
          <p><strong>Хрусталик</strong> является эластичной линзой с градиентом показателя преломления (n от 1.386 до 1.406), что устраняет сферическую аберрацию.</p>
        `;
      }
    }

    // --- 4. МОДУЛЬ 1: ПОЛНОЦЕННЫЙ ДВИЖОК РЕАЛЬНОГО ВРЕМЕНИ ДЛЯ ОПТИКИ И АККОМОДАЦИИ ---
    class OpticsRefractionModule extends BaseVisualModule {
      constructor(state) {
        super(state);
        this.time = 0;
        
        // Интерактивный объект (Свеча или Стрелка) — маслянистая инерция перетаскивания:
        // цель (пальцем) мгновенна, положение догоняет экспоненциально + выброс после отпускания
        this.objectType = 'candle'; // 'candle' | 'arrow'
        this.objectPos = new InertialPoint(-420, 0, 26, 3.0);
        this.objectHeight = 70; // полная высота объекта в Canvas-пикселях
        this.isDraggingObject = false;
        this.dragOffset = { x: 0, y: 0 };

        this.hoveredOrgan = null;

        // Физические константы сред глаза (совпадают с анатомией рисунка EYE)
        this.optics = {
          nAir: 1.000,
          nCornea: 1.376,
          nAqueous: 1.336,
          nLens: 1.406,
          nVitreous: 1.336,
          corneaC1: EYE.corneaC1,
          corneaR1: EYE.corneaR1,
          corneaC2: EYE.corneaC2,
          corneaR2: EYE.corneaR2,
          pupilX: EYE.pupilX,
          lensX: EYE.lensX,
          retinaR: EYE.retinaR - 2 // ВНУТРЕННЯЯ поверхность сетчатки — точка поглощения света
        };

        // Экспоненциальное сглаживание кривизны хрусталика (alpha аккомодации 0..1)
        this.accomSmooth = new SmoothValue(0, 7);

        // Буфер вычисленных лучей для рендеринга
        this.tracedRays = [];
        this.retinaImageStats = {
          tipY: 0,
          baseY: 0,
          midY: 0,
          blurCirclePx: 1.5,
          blurCircleMm: 0.02,
          isSharp: true,
          hits: []
        };
      }

      onEnter() {
        // Показываем тулбар Модуля 1 и виджет проекции на сетчатке
        document.getElementById('module1-toolbar').classList.remove('hidden');
        document.getElementById('retina-preview-card').classList.remove('hidden');
        // Виджет мог быть скрыт при предыдущем входе — после показа пересчитываем
        // реальный размер canvas (буфер = CSS-размер × DPR), иначе картинка
        // растягивается из старого маленького буфера.
        const kick = () => this.renderRetinaWidgetView();
        requestAnimationFrame(kick);
        setTimeout(kick, 120);
        setTimeout(kick, 360);
        if (!this._onWinResize) {
          this._onWinResize = () => this.renderRetinaWidgetView();
        }
        window.addEventListener('resize', this._onWinResize);
      }

      onExit() {
        document.getElementById('module1-toolbar').classList.add('hidden');
        document.getElementById('retina-preview-card').classList.add('hidden');
        if (this._onWinResize) {
          window.removeEventListener('resize', this._onWinResize);
        }
      }

      // Векторная формулировка закона Снеллиуса
      refractVector(I, N, eta) {
        const cosi = -Math.max(-1, Math.min(1, I.x * N.x + I.y * N.y));
        const sin2t = eta * eta * (1 - cosi * cosi);
        if (sin2t > 1.0) return null; // Полное внутреннее отражение
        const cost = Math.sqrt(1.0 - sin2t);
        return {
          x: eta * I.x + (eta * cosi - cost) * N.x,
          y: eta * I.y + (eta * cosi - cost) * N.y
        };
      }

      // Пересечение луча со сферической поверхностью в 2D
      intersectCircleSurface(origin, dir, center, radius, isConvexTowardRay) {
        const oc = { x: origin.x - center.x, y: origin.y - center.y };
        const b = 2 * (dir.x * oc.x + dir.y * oc.y);
        const c = oc.x * oc.x + oc.y * oc.y - radius * radius;
        const discr = b * b - 4 * c;
        if (discr < 0) return null;
        const sqrtD = Math.sqrt(discr);
        const t1 = (-b - sqrtD) / 2;
        const t2 = (-b + sqrtD) / 2;
        
        let t = null;
        if (isConvexTowardRay) {
          if (t1 > 0.001) t = t1;
          else if (t2 > 0.001) t = t2;
        } else {
          if (t2 > 0.001) t = t2;
          else if (t1 > 0.001) t = t1;
        }
        if (!t || t <= 0.001) return null;

        const hit = { x: origin.x + dir.x * t, y: origin.y + dir.y * t };
        let norm = { x: (hit.x - center.x) / radius, y: (hit.y - center.y) / radius };
        if (dir.x * norm.x + dir.y * norm.y > 0) {
          norm = { x: -norm.x, y: -norm.y };
        }
        return { t, hit, norm };
      }

      // Трассировка единичного луча через все оптические среды глаза
      traceSingleRay(origin, pupilTargetY, alpha, pupilRadius) {
        const path = [ { x: origin.x, y: origin.y } ];
        
        // Начальное направление к плоскости зрачка (x = pupilX)
        const dx = this.optics.pupilX - origin.x;
        const dy = pupilTargetY - origin.y;
        const len = Math.hypot(dx, dy);
        let dir = { x: dx / len, y: dy / len };
        let pt = { x: origin.x, y: origin.y };

        // 1. Передняя поверхность роговицы (n=1.0 -> 1.376)
        const hit1 = this.intersectCircleSurface(pt, dir, this.optics.corneaC1, this.optics.corneaR1, true);
        if (!hit1) return { path, blocked: true };
        path.push(hit1.hit);
        dir = this.refractVector(dir, hit1.norm, this.optics.nAir / this.optics.nCornea);
        if (!dir) return { path, blocked: true };
        pt = hit1.hit;

        // 2. Задняя поверхность роговицы (n=1.376 -> 1.336)
        const hit2 = this.intersectCircleSurface(pt, dir, this.optics.corneaC2, this.optics.corneaR2, true);
        if (!hit2) return { path, blocked: true };
        path.push(hit2.hit);
        dir = this.refractVector(dir, hit2.norm, this.optics.nCornea / this.optics.nAqueous);
        if (!dir) return { path, blocked: true };
        pt = hit2.hit;

        // 3. Диафрагма радужки и зрачок на плоскости pupilX
        if (Math.abs(dir.x) < 1e-6) return { path, blocked: true };
        const tIris = (this.optics.pupilX - pt.x) / dir.x;
        const yIris = pt.y + tIris * dir.y;
        if (tIris < 0 || Math.abs(yIris) > pupilRadius) {
          if (tIris > 0) path.push({ x: this.optics.pupilX, y: yIris, blockedOnIris: true });
          return { path, blocked: true, irisHitY: yIris };
        }

        // 4. Передняя поверхность хрусталика (n=1.336 -> 1.406)
        // При аккомодации alpha (0..1) хрусталик утолщается, радиусы уменьшаются (Гельмгольц)
        const tLens = EYE.lensT0 + EYE.lensT1 * alpha;
        const xAntLens = this.optics.lensX - tLens / 2;
        const R3 = 58.0 - alpha * 24.0;
        const c3 = { x: xAntLens + R3, y: 0 };
        const hit3 = this.intersectCircleSurface(pt, dir, c3, R3, true);
        if (!hit3) return { path, blocked: true };
        path.push(hit3.hit);
        dir = this.refractVector(dir, hit3.norm, this.optics.nAqueous / this.optics.nLens);
        if (!dir) return { path, blocked: true };
        pt = hit3.hit;

        // 5. Задняя поверхность хрусталика (n=1.406 -> 1.336)
        const xPostLens = this.optics.lensX + tLens / 2;
        const R4 = 42.0 - alpha * 14.0;
        const c4 = { x: xPostLens - R4, y: 0 };
        const hit4 = this.intersectCircleSurface(pt, dir, c4, R4, false);
        if (!hit4) return { path, blocked: true };
        path.push(hit4.hit);
        dir = this.refractVector(dir, hit4.norm, this.optics.nLens / this.optics.nVitreous);
        if (!dir) return { path, blocked: true };
        pt = hit4.hit;

        // 6. СЕТЧАТКА: строгое поглощение на её ВНУТРЕННЕЙ поверхности.
        // Берётся ближайшее прямое пересечение со сферой — луч физически не может
        // пройти дальше и «пробить» склеру насквозь.
        const hitRet = absorbOnRetina(pt, dir, this.optics.retinaR);
        if (hitRet) {
          path.push(hitRet);
          return { path, blocked: false, retinaHit: hitRet };
        }

        // Луч не пересекает сетчатку — жёстко обрывается (поглощение средой)
        return { path, blocked: true };
      }

      update(dt) {
        this.time += dt;

        // Маслянистая инерция объекта (экспоненциальное сглаживание + выброс после отпускания)
        this.objectPos.update(dt);

        // Дистанция от вершины роговицы (x = -180) до объекта
        const corneaApexX = this.optics.corneaC1.x - this.optics.corneaR1;
        const distPx = Math.abs(this.objectPos.x - corneaApexX);
        // Масштабирование: 200px ~ 1 метр
        const distMeters = Math.max(0.1, distPx / 200);
        this.state.telemetry.accommodationDist = distMeters;

        // Коэффициент аккомодации alpha (0..1)
        let alpha = 0;
        if (this.state.telemetry.isAutoAccommodation) {
          // Вычисляем требуемую кривизну хрусталика под дистанцию
          alpha = Math.max(0, Math.min(1.0, (1.0 / distMeters - 0.2) / 6.0));
        } else {
          alpha = this.state.telemetry.manualCiliaryTension;
        }
        // Экспоненциальное сглаживание кривизны: масло, а не ступеньки
        this.accomSmooth.set(alpha);
        alpha = this.accomSmooth.update(dt);

        // Радиус зрачка
        const pupilRadiusPx = Math.max(9, Math.min(34, this.state.telemetry.pupilDiameter * 4.4));

        // Генерация пучков лучей от 3-х точек объекта:
        // 1. Верхушка (Tip)
        // 2. Середина (Mid)
        // 3. Основание (Base)
        const halfH = this.objectHeight / 2;
        const originTip = { x: this.objectPos.x, y: this.objectPos.y - halfH };
        const originMid = { x: this.objectPos.x, y: this.objectPos.y };
        const originBase = { x: this.objectPos.x, y: this.objectPos.y + halfH };

        const rayCountPerOrigin = 7;
        const bundles = [
          { origin: originTip, color: '#fbbf24', type: 'tip' },
          { origin: originMid, color: '#00f0ff', type: 'mid' },
          { origin: originBase, color: '#f43f5e', type: 'base' }
        ];

        this.tracedRays = [];
        this.retinaImageStats.hits = [];
        const landingTipY = [];
        const landingBaseY = [];
        const landingMidY = [];

        bundles.forEach(bundle => {
          for (let i = 0; i < rayCountPerOrigin; i++) {
            // Распределение лучей по вертикальной апертуре зрачка
            const frac = (i / (rayCountPerOrigin - 1)) * 2 - 1; // -1 .. 1
            const targetY = frac * pupilRadiusPx * 0.92;

            const res = this.traceSingleRay(bundle.origin, targetY, alpha, pupilRadiusPx);
            this.tracedRays.push({
              path: res.path,
              color: bundle.color,
              blocked: res.blocked,
              type: bundle.type,
              retinaHit: res.retinaHit || null
            });

            if (!res.blocked && res.retinaHit) {
              this.retinaImageStats.hits.push(res.retinaHit);
              if (bundle.type === 'tip') landingTipY.push(res.retinaHit.y);
              if (bundle.type === 'base') landingBaseY.push(res.retinaHit.y);
              if (bundle.type === 'mid') landingMidY.push(res.retinaHit.y);
            }
          }
        });

        // Расчёт круга светорассеяния (Circle of Confusion)
        if (landingTipY.length >= 2) {
          const minY = Math.min(...landingTipY);
          const maxY = Math.max(...landingTipY);
          const blurSpreadPx = maxY - minY;
          this.retinaImageStats.blurCirclePx = blurSpreadPx;
          // 1 px сетчатки ~ 0.015 мм
          this.retinaImageStats.blurCircleMm = Number((blurSpreadPx * 0.015).toFixed(2));
          this.retinaImageStats.isSharp = blurSpreadPx < 3.2;
          this.retinaImageStats.tipY = landingTipY.reduce((a,b)=>a+b,0) / landingTipY.length;
          this.retinaImageStats.baseY = landingBaseY.length ? landingBaseY.reduce((a,b)=>a+b,0)/landingBaseY.length : -this.retinaImageStats.tipY;
          this.retinaImageStats.midY = landingMidY.length ? landingMidY.reduce((a,b)=>a+b,0)/landingMidY.length : 0;
        }

        this.state.telemetry.blurCircleMm = this.retinaImageStats.blurCircleMm;

        // Синхронизация статуса в UI
        this.updateToolbarStatus();
        this.renderRetinaWidgetView();
      }

      updateToolbarStatus() {
        const badge = document.getElementById('badge-focal-status');
        const text = document.getElementById('text-focal-status');
        const blurMmEl = document.getElementById('val-blur-mm');
        const blurDescEl = document.getElementById('val-retina-desc');

        if (!badge || !text) return;

        const blur = this.retinaImageStats.blurCircleMm;
        if (blurMmEl) blurMmEl.textContent = `${blur.toFixed(2)} мм`;

        if (this.retinaImageStats.isSharp) {
          badge.className = 'status-pill sharp';
          text.textContent = '🟢 Точный фокус на сетчатке';
          if (blurDescEl) blurDescEl.textContent = 'Резкое, перевёрнутое (1:0.32)';
        } else {
          badge.className = 'status-pill blur';
          if (this.state.telemetry.lensDiopters > 24) {
            text.textContent = `🔴 Расфокус перед сетчаткой (+${(blur*1.8).toFixed(1)} D)`;
            if (blurDescEl) blurDescEl.textContent = 'Фокус перед сетчаткой (размыто)';
          } else {
            text.textContent = `🔵 Фокус позади сетчатки (δ=${blur}мм)`;
            if (blurDescEl) blurDescEl.textContent = 'Фокус позади сетчатки (размыто)';
          }
        }
      }

      renderRetinaWidgetView() {
        const cvs = document.getElementById('retina-canvas-view');
        if (!cvs) return;
        const parent = cvs.parentElement;
        const targetW = parent ? parent.clientWidth : cvs.clientWidth;
        const targetH = parent ? parent.clientHeight : cvs.clientHeight;
        // Скрытый/схлопнутый виджет не должен обнулять буфер canvas
        if (targetW < 8 || targetH < 8) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
        if (cvs.width !== Math.round(targetW * dpr) || cvs.height !== Math.round(targetH * dpr)) {
          cvs.width = Math.round(targetW * dpr);
          cvs.height = Math.round(targetH * dpr);
        }
        const ctx = cvs.getContext('2d');
        const w = cvs.width;
        const h = cvs.height;

        ctx.clearRect(0, 0, w, h);

        // Масштаб привязан к РЕАЛЬНОМУ буферу canvas: в развёрнутом 4:3-окне
        // свеча/стрелка занимают ~70% высоты и всю доступную площадь, а не
        // остаются маленькой иконкой по центру.
        const scale = Math.max(0.35, Math.min(w / 74, h / 80));
        // Размытие мягко растёт вместе с рисунком, но не «съедает» его:
        // даже при расфокусе свеча остаётся узнаваемой.
        const blurPx = Math.max(0.2, this.retinaImageStats.blurCirclePx * 0.12 * Math.sqrt(Math.max(0.3, scale)));
        ctx.save();

        // Отрисовка перевёрнутого изображения свечи/стрелки на сетчатке
        const cx = w / 2;
        const cy = h / 2;

        // Координаты фигуры заданы в «математической» системе (Y вверх),
        // поэтому на экране (Y вниз) они уже дают перевёрнутое изображение.
        // Дополнительный scale(1,-1) возвращал свечу в прямое положение.
        ctx.translate(cx, cy - 9 * scale);

        if (this.objectType === 'candle') {
          // Воск свечи
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(-8 * scale, -20 * scale, 16 * scale, 36 * scale);

          // Фитиль
          ctx.fillStyle = '#334155';
          ctx.fillRect(-1.5 * scale, 16 * scale, 3 * scale, 6 * scale);

          // Пламя
          ctx.beginPath();
          ctx.ellipse(0, 26 * scale, 6 * scale, 12 * scale, 0, 0, Math.PI * 2);
          ctx.fillStyle = '#fbbf24';
          ctx.fill();
        } else {
          // Стрелка
          ctx.fillStyle = '#00f0ff';
          ctx.fillRect(-4 * scale, -24 * scale, 8 * scale, 34 * scale);
          ctx.beginPath();
          ctx.moveTo(-16 * scale, 10 * scale);
          ctx.lineTo(0, 30 * scale);
          ctx.lineTo(16 * scale, 10 * scale);
          ctx.closePath();
          ctx.fill();
        }

        ctx.restore();
      }

      render(ctx, camera) {
        ctx.save();

        // 1. Анатомический каркас глаза (Z-order: лучи ниже хрусталика/роговицы)
        this.drawLayer(ctx, 'eyeball', c => this.renderEyeballAnatomy(c));

        // 3. Трассировка физических лучей Снеллиуса — под биомеханикой (бесшовные стыки)
        this.drawLayer(ctx, 'rays', c => this.renderRayTracing(c));

        // 2. Биомеханика аккомодации (ресничная мышца, связки Цинна, деформация хрусталика)
        this.drawLayer(ctx, 'biomech', c => this.renderBiomechanics(c));

        // 4. Интерактивный светящийся объект (Свеча / Стрелка)
        this.drawLayer(ctx, 'object', c => this.renderInteractiveObject(c));

        // 5. Проекция уменьшенного и перевёрнутого изображения на сетчатке
        this.drawLayer(ctx, 'retinal-image', c => this.renderRetinalProjectedImage(c));

        ctx.restore();
      }

      // Слои Focus & Fade Engine для М1
      getLayers() {
        return ['eyeball', 'rays', 'biomech', 'object', 'retinal-image'];
      }
      getFocusLayer(organKey) {
        const map = {
          sclera: 'eyeball', choroid: 'eyeball', retina: 'eyeball', cornea: 'eyeball',
          lens: 'biomech', iris: 'biomech', ciliary: 'biomech'
        };
        return map[organKey] || null;
      }
      getFocusCenter(key) {
        const map = {
          eyeball: { x: 40, y: -20 }, rays: { x: -220, y: 0 }, biomech: { x: EYE.lensX, y: 30 },
          object: { x: this.objectPos.x, y: this.objectPos.y }, 'retinal-image': { x: 149, y: 0 },
          lens: { x: EYE.lensX, y: 0 }, iris: { x: EYE.pupilX, y: 0 }, ciliary: { x: EYE.ciliary.x, y: EYE.ciliary.y },
          cornea: { x: -155, y: 0 }, retina: { x: 130, y: 0 }, sclera: { x: 100, y: -60 }
        };
        return map[key] || { x: 0, y: 0 };
      }

      renderEyeballAnatomy(ctx) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        // Склера с бесшовным лимбом, сосудистая с пигментным эпителием, сетчатка, роговица
        paint.sclera(ctx, this.hoveredOrgan === 'sclera');
        paint.choroid(ctx, this.hoveredOrgan === 'choroid');
        paint.retina(ctx, this.hoveredOrgan === 'retina');
        paint.cornea(ctx, this.hoveredOrgan === 'cornea');
      }

      renderBiomechanics(ctx) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        // Натяжение ресничной мышцы alpha (0..1) — маслянисто сглажено в update()
        const alpha = Math.max(0, Math.min(1.0, this.accomSmooth.current));
        const pupilRadiusPx = Math.max(10, Math.min(34, this.state.telemetry.pupilDiameter * 4.4));

        // 1. Цилиарное тело с отростками
        // 2. Волокна цинновой связки с динамическим натяжением
        paint.ciliary(ctx, this.hoveredOrgan === 'ciliary', alpha, this.time);

        // 3. Радужная оболочка и зрачковый край
        paint.iris(ctx, this.hoveredOrgan === 'iris', pupilRadiusPx);

        // 4. Хрусталик (деформация по Гельмгольцу)
        paint.lens(ctx, this.hoveredOrgan === 'lens', alpha);
      }

      renderRayTracing(ctx) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        this.tracedRays.forEach(ray => {
          if (!ray.path || ray.path.length < 2) return;

          // Луч рисуется строго по трассированному пути и заканчивается ровно там,
          // где поглощается: на внутренней поверхности сетчатки или на радужке
          const first = ray.path[0];
          const last = ray.path[ray.path.length - 1];

          const grad = ctx.createLinearGradient(first.x, first.y, last.x, last.y);
          if (ray.blocked && !last.blockedOnIris) {
            grad.addColorStop(0, 'rgba(244, 63, 94, 0.22)');
            grad.addColorStop(1, 'rgba(244, 63, 94, 0.35)');
          } else {
            grad.addColorStop(0, 'rgba(251, 191, 36, 0.32)');
            grad.addColorStop(1, last.blockedOnIris ? 'rgba(244, 63, 94, 0.5)' : ray.color);
          }

          ctx.beginPath();
          ctx.moveTo(first.x, first.y);
          for (let i = 1; i < ray.path.length; i++) {
            ctx.lineTo(ray.path[i].x, ray.path[i].y);
          }
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.35;
          ctx.stroke();

          // Светящееся пятно поглощения на зрачке, если луч отсечён
          if (last.blockedOnIris) {
            const g = ctx.createRadialGradient(last.x, last.y, 0.5, last.x, last.y, 8);
            g.addColorStop(0, 'rgba(251, 113, 133, 0.9)');
            g.addColorStop(1, 'rgba(244, 63, 94, 0)');
            ctx.beginPath();
            ctx.arc(last.x, last.y, 8, 0, Math.PI * 2);
            ctx.fillStyle = g;
            ctx.fill();
          }

          // Светящееся пятно поглощения на внутренней поверхности сетчатки
          if (ray.retinaHit) {
            const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.8 + last.y * 0.05);
            const g = ctx.createRadialGradient(last.x, last.y, 0.5, last.x, last.y, 11);
            g.addColorStop(0, `rgba(255, 255, 224, ${0.75 + 0.2 * pulse})`);
            g.addColorStop(0.35, `rgba(0, 255, 157, ${0.35 + 0.22 * pulse})`);
            g.addColorStop(1, 'rgba(0, 255, 157, 0)');
            ctx.beginPath();
            ctx.arc(last.x, last.y, 11, 0, Math.PI * 2);
            ctx.fillStyle = g;
            ctx.fill();
          }
        });
      }

      renderInteractiveObject(ctx) {
        const ox = this.objectPos.x;
        const oy = this.objectPos.y;
        const halfH = this.objectHeight / 2;

        ctx.save();

        // Индикатор дистанции над объектом
        const distMeters = this.state.telemetry.accommodationDist;
        ctx.font = '11px Fira Code';
        ctx.fillStyle = '#00f0ff';
        ctx.textAlign = 'center';
        ctx.fillText(`d = ${distMeters.toFixed(2)} м [Перетащите]`, ox, oy - halfH - 24);

        // Стрелка или свеча
        if (this.objectType === 'candle') {
          // Корпус свечи (воск)
          const candleW = 16;
          const candleH = 46;
          const candleTopY = oy - halfH + 20;

          ctx.fillStyle = '#e2e8f0';
          ctx.fillRect(ox - candleW / 2, candleTopY, candleW, candleH);

          // Подсвечник
          ctx.fillStyle = '#475569';
          ctx.beginPath();
          ctx.ellipse(ox, candleTopY + candleH, 18, 6, 0, 0, Math.PI * 2);
          ctx.fill();

          // Фитиль
          ctx.strokeStyle = '#1e293b';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(ox, candleTopY);
          ctx.lineTo(ox, candleTopY - 6);
          ctx.stroke();

          // Анимированное живое пламя свечи
          const flameFlicker = Math.sin(this.time * 12) * 2;
          const flameY = candleTopY - 14 + flameFlicker * 0.5;

          ctx.beginPath();
          ctx.ellipse(ox, flameY, 8 + flameFlicker * 0.4, 14, 0, 0, Math.PI * 2);
          const flameGrad = ctx.createRadialGradient(ox, flameY, 2, ox, flameY, 14);
          flameGrad.addColorStop(0, '#ffffff');
          flameGrad.addColorStop(0.3, '#fbbf24');
          flameGrad.addColorStop(0.8, '#f97316');
          flameGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
          ctx.fillStyle = flameGrad;
          ctx.fill();
  
        } else {
          // Оптическая стрелка
          ctx.lineWidth = 6;
          ctx.strokeStyle = '#00f0ff';
          ctx.beginPath();
          ctx.moveTo(ox, oy + halfH);
          ctx.lineTo(ox, oy - halfH);
          ctx.stroke();

          // Наконечник стрелки
          ctx.fillStyle = '#00f0ff';
          ctx.beginPath();
          ctx.moveTo(ox - 14, oy - halfH + 18);
          ctx.lineTo(ox, oy - halfH);
          ctx.lineTo(ox + 14, oy - halfH + 18);
          ctx.closePath();
            ctx.fill();
          }

        // Подсветка зоны захвата курсора
        ctx.beginPath();
        ctx.arc(ox, oy, halfH + 12, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.25)';
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.restore();
      }

      renderRetinalProjectedImage(ctx) {
        const stats = this.retinaImageStats;
        const hits = stats.hits || [];
        const tipY = stats.tipY;
        const baseY = stats.baseY;
        const isSharp = stats.isSharp;
        const R = this.optics.retinaR; // внутренняя поверхность сетчатки

        if (!hits.length && Math.abs(tipY) < 0.01 && Math.abs(baseY) < 0.01) return;

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.4);

        if (hits.length) {
          const ys = hits.map(h => h.y);
          const spread = Math.max(...ys) - Math.min(...ys);
          const cy = ys.reduce((a, b) => a + b, 0) / ys.length;
          const cx = hits.reduce((a, b) => a + b.x, 0) / hits.length;

          if (!isSharp) {
            // Размытый эллипс светорассеяния (фокус перед сетчаткой или позади неё)
            const rx = 6 + Math.min(30, spread * 0.35);
            const ry = 6 + Math.min(38, spread * 0.5);
            const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, Math.max(rx, ry));
            g.addColorStop(0, `rgba(251, 191, 36, ${0.30 + 0.16 * pulse})`);
            g.addColorStop(0.5, `rgba(251, 191, 36, ${0.15 + 0.1 * pulse})`);
            g.addColorStop(1, 'rgba(251, 191, 36, 0)');
            ctx.beginPath();
            ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
            ctx.fillStyle = g;
            ctx.fill();
          } else {
            // Светящееся пятно точного фокуса на сетчатке
            const g = ctx.createRadialGradient(cx, cy, 0.5, cx, cy, 16);
            g.addColorStop(0, `rgba(255, 255, 224, ${0.55 + 0.25 * pulse})`);
            g.addColorStop(0.4, `rgba(0, 255, 157, ${0.3 + 0.18 * pulse})`);
            g.addColorStop(1, 'rgba(0, 255, 157, 0)');
            ctx.beginPath();
            ctx.ellipse(cx, cy, 10, 10 + spread * 0.4, 0, 0, Math.PI * 2);
            ctx.fillStyle = g;
            ctx.fill();
          }

          // Точки падения лучей — точные пересечения со сферой сетчатки
          hits.forEach((h, i) => {
            const ph = 0.5 + 0.5 * Math.sin(this.time * 3 + i * 0.8);
            const g = ctx.createRadialGradient(h.x, h.y, 0.3, h.x, h.y, 7);
            g.addColorStop(0, `rgba(224, 255, 236, ${0.6 + 0.3 * ph})`);
            g.addColorStop(1, 'rgba(0, 255, 157, 0)');
            ctx.beginPath();
            ctx.arc(h.x, h.y, 7, 0, Math.PI * 2);
            ctx.fillStyle = g;
            ctx.fill();
          });
        }

        // Перевёрнутое изображение — плавная дуга ВДОЛЬ сетчатки (без обрубленных концов)
        const xOf = (yy) => Math.sqrt(Math.max(0, R * R - yy * yy));
        const aTip = Math.atan2(tipY, xOf(tipY));
        const aBase = Math.atan2(baseY, xOf(baseY));
        const aMin = Math.min(aTip, aBase), aMax = Math.max(aTip, aBase);
        const imgR = R - 5;
        ctx.beginPath();
        for (let i = 0; i <= 24; i++) {
          const a = aMin + (aMax - aMin) * (i / 24);
          const px = Math.cos(a) * imgR, py = Math.sin(a) * imgR;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = isSharp ? 'rgba(0, 255, 157, 0.75)' : 'rgba(251, 191, 36, 0.55)';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Пульсация фоторецепторов вдоль участка падения света
        const count = this.state.perf ? this.state.perf.scale(14) : 14;
        for (let i = 0; i <= count; i++) {
          const a = aMin + (aMax - aMin) * (i / count);
          const px = Math.cos(a) * (R - 3.5), py = Math.sin(a) * (R - 3.5);
          const ph = 0.5 + 0.5 * Math.sin(this.time * 3.2 + i * 0.6);
          ctx.beginPath();
          ctx.arc(px, py, 1.5 + ph * 1.3, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(0, 255, 157, ${0.22 + 0.4 * ph})`;
          ctx.fill();
        }

        ctx.restore();
      }

      hitTestOrgan(worldPt) {
        const x = worldPt.x, y = worldPt.y;
        const P = Math.PI;
        const alpha = Math.max(0, Math.min(1.0, this.accomSmooth.current));
        const pupilRadiusPx = Math.max(10, Math.min(34, this.state.telemetry.pupilDiameter * 4.4));

        // Роговица — гладкий купол Безье (isPointInStroke)
        const span = EYE.corneaSpanY;
        const a1x = corneaEdge(1).x;
        const apex1 = EYE.corneaC1.x - EYE.corneaR1;
        const cornea = new Path2D();
        cornea.moveTo(a1x, span);
        cornea.bezierCurveTo(a1x - 18, span * 0.72, apex1 - 2, span * 0.4, apex1, 0);
        cornea.bezierCurveTo(apex1 - 2, -span * 0.4, a1x - 18, -span * 0.72, a1x, -span);
        if (this.strokeHit(cornea, x, y, 12)) return 'cornea';

        // Хрусталик — двояковыпуклая фигура из кубических кривых
        const halfT = (EYE.lensT0 + EYE.lensT1 * alpha) / 2;
        const hy = EYE.lensHalfH + alpha * 2;
        const lx = EYE.lensX;
        const lens = new Path2D();
        lens.moveTo(lx, -hy);
        lens.bezierCurveTo(lx - halfT * 1.5, -hy * 0.58, lx - halfT * 1.5, hy * 0.58, lx, hy);
        lens.bezierCurveTo(lx + halfT * 1.5, hy * 0.58, lx + halfT * 1.5, -hy * 0.58, lx, -hy);
        lens.closePath();
        if (this.fillHit(lens, x, y)) return 'lens';

        // Радужка — сомкнутые кривые от корня к краю зрачка
        const iris = new Path2D();
        [-1, 1].forEach(side => {
          const root = { x: EYE.irisRoot.x, y: side * EYE.irisRoot.y };
          const margin = { x: EYE.pupilX, y: side * pupilRadiusPx };
          iris.moveTo(root.x, root.y);
          iris.bezierCurveTo(root.x + 9, root.y - side * 12, margin.x - 16, margin.y + side * 16, margin.x, margin.y);
          iris.bezierCurveTo(margin.x - 8, margin.y + side * 24, root.x - 12, root.y + side * 16, root.x - 7, root.y + side * 7);
          iris.closePath();
        });
        if (this.fillHit(iris, x, y)) return 'iris';

        // Ресничное тело + волокна цинновой связки
        const ciliaryBody = new Path2D();
        [-1, 1].forEach(side => {
          ciliaryBody.ellipse(EYE.ciliary.x + alpha * 3.5, side * (EYE.ciliary.y - alpha * 4.5), 15 + alpha * 3, 10 + alpha * 2.5, side * 0.32, 0, P * 2);
        });
        if (this.fillHit(ciliaryBody, x, y)) return 'ciliary';
        const zonule = new Path2D();
        [-1, 1].forEach(side => {
          for (let k = -3; k <= 3; k++) {
            const sx = EYE.ciliary.x + 8 + k * 2.6;
            const sy = side * (EYE.ciliary.y - 10 - Math.abs(k) * 0.8);
            const ex = EYE.lensX - 2 + k * 1.2;
            const ey = side * (EYE.lensHalfH - 3 + Math.abs(k) * 1.1);
            zonule.moveTo(sx, sy);
            zonule.quadraticCurveTo((sx + ex) / 2, (sy + ey) / 2 + side * alpha * 5, ex, ey);
          }
        });
        if (this.strokeHit(zonule, x, y, 8)) return 'ciliary';

        // Сетчатка — тонкая дуга (isPointInStroke)
        const retina = new Path2D();
        retina.arc(0, 0, EYE.retinaR, -EYE.wallA, EYE.wallA);
        if (this.strokeHit(retina, x, y, 10)) return 'retina';

        // Сосудистая оболочка — тонкая дуга
        const choroid = new Path2D();
        choroid.arc(0, 0, EYE.choroidR, -EYE.wallA, EYE.wallA);
        if (this.strokeHit(choroid, x, y, 11)) return 'choroid';

        // Склера — толстая дуга (isPointInStroke)
        const sclera = new Path2D();
        sclera.arc(0, 0, EYE.scleraR, -EYE.wallA, EYE.wallA);
        if (this.strokeHit(sclera, x, y, 20)) return 'sclera';

        return null;
      }

      handlePointerDown(pt, e) {
        // Захват объекта — мгновенный отклик на касание (0 задержки)
        const halfH = this.objectHeight / 2;
        const dObj = Math.hypot(pt.x - this.objectPos.x, pt.y - this.objectPos.y);
        if (dObj < halfH + 24) {
          this.isDraggingObject = true;
          this.objectPos.grab();
          this.dragOffset.x = pt.x - this.objectPos.x;
          this.dragOffset.y = pt.y - this.objectPos.y;
          return true;
        }

        // Проверка клика по органу для открытия физиологической карточки
        const organ = this.hitTestOrgan(pt);
        if (organ) {
          app.openIsolation(organ);
          return true;
        }

        return false;
      }

      handlePointerMove(pt, e) {
        if (this.isDraggingObject) {
          const tx = Math.max(-1050, Math.min(-240, pt.x - this.dragOffset.x));
          const ty = Math.max(-190, Math.min(190, pt.y - this.dragOffset.y));
          this.objectPos.move(tx, ty);
          return true;
        }

        const organ = this.hitTestOrgan(pt);
        if (organ !== this.hoveredOrgan) {
          this.hoveredOrgan = organ;
          if (e && e.target && e.target.style) e.target.style.cursor = organ ? 'pointer' : 'default';
        }
        return false;
      }

      handlePointerUp(pt, e) {
        if (this.isDraggingObject) {
          this.isDraggingObject = false;
          this.objectPos.release();
          return true;
        }
        return false;
      }

      getTheoryContent() {
        return `
          <h3>🔬 Геометрическая оптика и аккомодация глаза</h3>
          <p>Оптическая сила глаза человека составляет в покое около <strong>+58.6 дптр</strong> (по модели Гульстранда). Главные преломляющие среды:</p>
          <ul>
            <li><strong>Роговица:</strong> +43.05 D (n = 1.376). Фиксированная рефракция.</li>
            <li><strong>Хрусталик:</strong> +19.1 D до +33.0 D (n = 1.406). Адаптивная линза.</li>
          </ul>
          <div class="formula-badge">n₁ · sin(θ₁) = n₂ · sin(θ₂) &nbsp;&nbsp;|&nbsp;&nbsp; 1/f = 1/d + 1/f'</div>
          <p><strong>Теория аккомодации Гельмгольца:</strong> При взгляде вблизь ресничная мышца сокращается, ослабляя натяжение цинновых связок. Эластичная капсула хрусталика округляется, увеличивая кривизну передней и задней поверхностей и добавляя до +14 дптр преломляющей силы.</p>
          <p><strong>Зрачковый рефлекс:</strong> При сужении зрачка (миоз) отсекаются краевые лучи, снижая сферическую аберрацию и увеличивая глубину резкости даже при неполной аккомодации.</p>
        `;
      }
    }

    
    // --- 5. МОДУЛЬ 2: МОЛЕКУЛЯРНАЯ ФОТОТРАНСДУКЦИЯ (КАСКАД РОДОПСИНА) ---
    class PhototransductionModule extends BaseVisualModule {
      constructor(state) {
        super(state);
        this.time = 0;
        this.photonFlux = 0; // 0..2000 lux
        this.photonFluxTarget = 0; // цель для маслянистого сглаживания
        this.flashTimer = 0;
        this.darkAdaptTimer = 0;
        this.slowMo = false; // замедленная съёмка каскада (0.35×)

        // Биофизические переменные фоторецептора
        this.cgmp = 4.5; // мкмоль/л (4.5 в темноте -> 1.0 на свету)
        this.targetCgmp = 4.5;
        this.vm = -40.0; // мВ (-40 мВ в темноте -> -75 мВ на свету)
        this.targetVm = -40.0;
        this.iDark = -35.0; // пА
        this.glutamateRelease = 1.0; // 1.0 в темноте -> 0.0 при гиперполяризации
        this.rhodopsinBleached = 0.0; // доля обесцвеченного ретиналя (0..1)
        this.activeMetarhodopsin = 0.0; // активный R* (0..1)
        this.activePde = 0.0; // активная ФДЭ6 (0..1)

        // Осциллограф: история потенциала Vm(t)
        this.vmHistory = new Array(120).fill(-40.0);
        this._vmHistoryAcc = 0;

        // ======================================================================
        // 4-ФАЗНАЯ БИОХИМИЯ: частицы живут по циклу
        //   рождение -> транспорт (Безье) -> взаимодействие (волна) -> затухание
        // ======================================================================
        this.waves = []; // волны поглощения у принимающих узлов

        // 1. Ионы Na+/Ca2+ (темновой ток): источник — внеклеточное пространство,
        //    цель — CNG-канал; при взаимодействии канал получает импульс открытия
        this.darkCurrentIons = [];
        for (let i = 0; i < 26; i++) {
          const side = i % 2 === 0 ? -1 : 1;
          const cy = [-100, 0, 100][i % 3];
          this.darkCurrentIons.push(new BioParticle({
            src:  { x: side * 245, y: -150 + (i % 5) * 12 },
            ctrl: { x: side * 258, y: cy - 60 },
            dst:  { x: side * 252, y: cy },
            type: Math.random() < 0.8 ? 'na' : 'ca',
            baseColor: Math.random() < 0.8 ? [56, 189, 248] : [251, 191, 36],
            activeColor: [0, 255, 157],
            radius: Math.random() < 0.8 ? 2.5 : 3.5,
            speed: 1,
            spread: 12,
            transportDur: 2.0 + (i % 4) * 0.45,
            onInteract: (world) => { world.channelPulse = Math.min(1, (world.channelPulse || 0) + 0.12); }
          }));
        }

        // 2. Молекулы cGMP: рождение у гуанилилциклазы (GC), транспорт к CNG-каналам;
        //    при активной ФДЭ6 часть гидролизуется (цвет -> серый 5'-GMP)
        this.cgmpParticles = [];
        for (let i = 0; i < 24; i++) {
          const side = i % 2 === 0 ? -1 : 1;
          const cy = [-100, 0, 100][i % 3];
          this.cgmpParticles.push(new BioParticle({
            src:  { x: 180, y: -46 },                  // гуанилилциклаза на диске
            ctrl: { x: side * 80, y: cy - 70 },
            dst:  { x: side * 252, y: cy },            // CNG-канал
            type: 'cgmp',
            baseColor: [0, 240, 255],
            activeColor: [0, 255, 157],
            radius: 3.2,
            spread: 18,
            transportDur: 2.6 + (i % 5) * 0.35,
            onInteract: (world, p) => {
              // Гидролиз ФДЭ6: молекула становится неактивной 5'-GMP
              if (world.activePde > 0.3 && Math.sin(p.time * 3 + i) > 0) {
                p.cfg.baseColor = [100, 116, 139];
                p.cfg.activeColor = [100, 116, 139];
              }
            }
          }));
        }

        // 3. Везикулы глутамата: рождение на ленточном синапсе, транспорт в щель,
        //    взаимодействие с постсинаптической мембраной (волна поглощения)
        this.glutamateVesicles = [];
        for (let i = 0; i < 18; i++) {
          this.glutamateVesicles.push(new BioParticle({
            src:  { x: -30 + (i % 7) * 10, y: 205 },
            ctrl: { x: -80 + (i % 5) * 40, y: 235 },
            dst:  { x: -75 + (i % 6) * 30, y: 258 },
            type: 'glutamate',
            baseColor: [0, 255, 157],
            activeColor: [168, 85, 247],
            radius: 3.8,
            spread: 10,
            transportDur: 1.7 + (i % 3) * 0.4,
            decayDur: 0.9
          }));
        }

        // 4. Фотоны (hν): рождение над мембраной, транспорт к диску с родопсином,
        //    взаимодействие — фотоизомеризация (волна у родопсина)
        this.photons = [];
        this._photonSpawnAcc = 0;

        this.hoveredMolecule = null;
        this.channelPulse = 0; // плавная реакция CNG-каналов
      }

      // Волна поглощения при взаимодействии частицы с принимающим узлом
      emitWave(x, y, color) {
        if (this.waves.length > 24) this.waves.shift();
        this.waves.push({ x, y, r: 2, alpha: 1, color });
      }

      // Слои для Focus & Fade Engine (порядок = порядок проявления при возврате)
      getLayers() {
        return ['segment', 'discs', 'cng', 'ions', 'cgmp', 'glutamate', 'photons'];
      }

      // Молекулярный ключ -> анатомический слой-владелец
      getFocusLayer(organKey) {
        const map = {
          rhodopsin: 'discs', transducin: 'discs', pde6: 'discs',
          cng: 'cng', synapse: 'glutamate'
        };
        return map[organKey] || null;
      }

      getFocusCenter(key) {
        const map = {
          segment: { x: 0, y: -20 }, discs: { x: -120, y: -46 }, cng: { x: -252, y: 0 },
          ions: { x: 0, y: -80 }, cgmp: { x: 80, y: -46 }, glutamate: { x: 0, y: 225 }, photons: { x: 0, y: -120 },
          rhodopsin: { x: -120, y: -46 }, transducin: { x: -30, y: -46 }, pde6: { x: 80, y: -46 },
          cng: { x: -252, y: 0 }, synapse: { x: 0, y: 225 }
        };
        return map[key] || { x: 0, y: 0 };
      }

      onEnter() {
        document.getElementById('module2-toolbar').classList.remove('hidden');
        document.getElementById('module2-oscilloscope').classList.remove('hidden');
        // Скрываем тулбары других модулей
        document.getElementById('module1-toolbar').classList.add('hidden');
        document.getElementById('retina-preview-card').classList.add('hidden');
        document.getElementById('module3-toolbar').classList.add('hidden');
        document.getElementById('module3-receptive-card').classList.add('hidden');
        document.getElementById('module3-color-card').classList.add('hidden');
      }

      onExit() {
        document.getElementById('module2-toolbar').classList.add('hidden');
        document.getElementById('module2-oscilloscope').classList.add('hidden');
      }

      triggerFlash() {
        this.flashTimer = 1.0;
        // Фаза рождения фотонов (hν): плавное проявление у источника, затем
        // транспорт по Безье к диску с родопсином и волна поглощения (фотоизомеризация)
        for (let i = 0; i < 26; i++) {
          this.photons.push(new BioParticle({
            src:  { x: -230 + (i / 25) * 460, y: -215 },
            ctrl: { x: -120 + (i % 9) * 30, y: -140 },
            dst:  { x: -160 + (i % 5) * 80, y: -46 },
            type: 'photon',
            baseColor: [251, 191, 36],
            activeColor: [255, 255, 255],
            radius: 2.6,
            spread: 8,
            transportDur: 0.55 + (i % 4) * 0.12,
            decayDur: 0.5
          }));
        }
      }

      // Мгновенный сброс каскада в темноту: ни потокa фотонов, ни накопленных частиц
      resetToDark() {
        this.photonFlux = 0;
        this.photonFluxTarget = 0;
        this.flashTimer = 0;
        this.darkAdaptTimer = 0;
        this.photons = [];
        this._photonSpawnAcc = 0;
        this.rhodopsinBleached = 0;
        this.activeMetarhodopsin = 0;
        this.activePde = 0;
        this.cgmp = 4.5;
        this.targetCgmp = 4.5;
        this.vm = -40.0;
        this.targetVm = -40.0;
        this.iDark = -35.0;
        this.glutamateRelease = 1.0;
        this.vmHistory = new Array(120).fill(-40.0);
        const slider = document.getElementById('slider-photon-flux');
        if (slider) slider.value = 0;
        const label = document.getElementById('label-photon-flux');
        if (label) label.textContent = '0 lx (Темнота)';
        const st = document.getElementById('text-phototrans-state');
        if (st) st.textContent = 'Темнота: 11-цис-ретиналь восстановлен, CNG-каналы открыты';
        this.state.telemetry.photoreceptorPotential = this.vm;
        this.state.telemetry.cgmpConcentration = this.cgmp;
      }

      triggerDarkAdaptation() {
        this.darkAdaptTimer = 1.5;
        this.photonFlux = 0;
        this.photonFluxTarget = 0;
        const slider = document.getElementById('slider-photon-flux');
        if (slider) slider.value = 0;
        const label = document.getElementById('label-photon-flux');
        if (label) label.textContent = '0 lx (Темнота)';
      }

      update(dt) {
        if (this.slowMo) dt *= 0.35;
        this.time += dt;

        // Маслянистое сглаживание светового потока (экспоненциальное, без ступенек)
        if (this.photonFluxTarget === undefined) this.photonFluxTarget = this.photonFlux;
        this.photonFlux = damp(this.photonFlux, this.photonFluxTarget, 7, dt);

        // Вспышка фотонов и таймеры
        if (this.flashTimer > 0) {
          this.flashTimer -= dt;
          this.activeMetarhodopsin = Math.min(1.0, this.activeMetarhodopsin + dt * 4.0);
        } else {
          const fluxRatio = Math.min(1.0, this.photonFlux / 1200);
          this.activeMetarhodopsin += (fluxRatio - this.activeMetarhodopsin) * Math.min(1, dt * 2.5);
        }

        // Активация Трансдуцина и ФДЭ6
        this.activePde += (this.activeMetarhodopsin - this.activePde) * Math.min(1, dt * 3.5);

        // Темновая адаптация / регенерация 11-цис-ретиналя
        if (this.darkAdaptTimer > 0) {
          this.darkAdaptTimer -= dt;
          this.rhodopsinBleached = Math.max(0, this.rhodopsinBleached - dt * 0.7);
          this.activeMetarhodopsin = Math.max(0, this.activeMetarhodopsin - dt * 2.0);
        } else {
          this.rhodopsinBleached = Math.min(1.0, this.rhodopsinBleached + this.activeMetarhodopsin * dt * 0.08);
        }

        // Расчёт уровня цГМФ: гидролиз активной ФДЭ6
        // Базовый синтез гуанилилциклазой = 4.5 μM
        this.targetCgmp = Math.max(0.8, 4.5 - this.activePde * 3.7);
        this.cgmp += (this.targetCgmp - this.cgmp) * Math.min(1, dt * 3.0);

        // Темновой ток I_dark пропорционален доле открытых CNG-каналов (кооперативность Хилла n=3)
        const channelOpenFraction = Math.pow(this.cgmp / 4.5, 3.0);
        this.iDark = -35.0 * channelOpenFraction;

        // Мембранный потенциал Vm: от -40 мВ (в темноте) до -75 мВ (при максимальном свете)
        this.targetVm = -75.0 + channelOpenFraction * 35.0;
        this.vm += (this.targetVm - this.vm) * Math.min(1, dt * 4.0);

        // Выброс глутамата пропорционален деполяризации (активности потенциалзависимых Ca2+ каналов синапса)
        this.glutamateRelease = Math.max(0, Math.min(1.0, (this.vm - (-72.0)) / 32.0));

        // Обновление телеметрии ядра
        this.state.telemetry.photoreceptorPotential = this.vm;
        this.state.telemetry.cgmpConcentration = this.cgmp;

        // Кольцевой буфер осциллографа — детерминированная выборка с мягким шумом
        this._vmHistoryAcc += dt;
        if (this._vmHistoryAcc >= 0.05) {
          this._vmHistoryAcc = 0;
          this.vmHistory.push(this.vm + Math.sin(this.time * 9.1) * 0.22 + Math.sin(this.time * 3.7) * 0.14);
          this.vmHistory.shift();
        }

        // ======================================================================
        // 4-ФАЗНЫЙ ЦИКЛ ЧАСТИЦ (рождение -> транспорт -> взаимодействие -> затухание)
        // ======================================================================
        const layers = this.getLayers();
        if (this.layerAlpha('ions') > 0.02) {
          this.darkCurrentIons.forEach(p => p.update(dt * (channelOpenFraction > 0.05 ? 1 : 0.15), this));
        }
        if (this.layerAlpha('cgmp') > 0.02) {
          this.cgmpParticles.forEach(p => p.update(dt, this));
        }
        if (this.layerAlpha('glutamate') > 0.02 && this.glutamateRelease > 0.02) {
          this.glutamateVesicles.forEach(p => p.update(dt * this.glutamateRelease, this));
        }
        if (this.layerAlpha('photons') > 0.02) {
          this.photons.forEach(p => p.update(dt, this));
        }
        // Спавн фотонов при постоянном потоке (плавный поток без рывков)
        if (this.photonFlux > 20 && this.layerAlpha('photons') > 0.15) {
          this._photonSpawnAcc += dt * (this.photonFlux / 700);
          while (this._photonSpawnAcc >= 1 && this.photons.length < 60) {
            this._photonSpawnAcc -= 1;
            this.photons.push(new BioParticle({
              src:  { x: -230 + Math.random() * 460, y: -215 },
              ctrl: { x: -120 + Math.random() * 240, y: -140 },
              dst:  { x: -160 + Math.random() * 320, y: -46 },
              type: 'photon',
              baseColor: [251, 191, 36],
              activeColor: [255, 255, 255],
              radius: 2.4,
              spread: 8,
              transportDur: 1.2,
              decayDur: 0.5
            }));
          }
        }
        // Волны поглощения: плавное расширение и растворение (easeOutCubic)
        for (let i = this.waves.length - 1; i >= 0; i--) {
          const w = this.waves[i];
          w.r += dt * 55;
          w.alpha -= dt * 1.9;
          if (w.alpha <= 0) this.waves.splice(i, 1);
        }
        // Плавное затухание импульса CNG-каналов
        this.channelPulse = Math.max(0, (this.channelPulse || 0) - dt * 1.4);

        // Отрисовка UI тулбара и осциллографа
        this.updateModule2UI();
      }

      updateModule2UI() {
        const valMv = document.getElementById('val-osc-mv');
        const valCgmp = document.getElementById('val-osc-cgmp');
        const valIdark = document.getElementById('val-osc-idark');
        const valGlut = document.getElementById('val-osc-glutamate');
        const badgeState = document.getElementById('badge-phototrans-state');
        const textState = document.getElementById('text-phototrans-state');

        if (valMv) valMv.textContent = `${this.vm.toFixed(1)} мВ`;
        if (valCgmp) valCgmp.textContent = `${this.cgmp.toFixed(2)} μM`;
        if (valIdark) valIdark.textContent = `${this.iDark.toFixed(1)} pA`;
        if (valGlut) {
          const pct = Math.round(this.glutamateRelease * 100);
          valGlut.textContent = pct > 10 ? `${pct}% (Выброс)` : '0% (Блокирован)';
          valGlut.style.color = pct > 10 ? 'var(--green-bio)' : 'var(--rose-action)';
        }

        if (badgeState && textState) {
          if (this.vm > -48) {
            badgeState.className = 'status-pill sharp';
            textState.textContent = 'Темновой ток (-40 мВ, Деполяризация)';
          } else if (this.vm < -65) {
            badgeState.className = 'status-pill blur';
            textState.textContent = 'Световая гиперполяризация (-75 мВ)';
          } else {
            badgeState.className = 'status-pill';
            textState.textContent = 'Переходное состояние';
          }
        }

        this.renderOscilloscopeCanvas();
      }

      renderOscilloscopeCanvas() {
        const cvs = document.getElementById('canvas-oscilloscope');
        if (!cvs) return;
        const parent = cvs.parentElement;
        const targetW = parent ? parent.clientWidth : cvs.clientWidth;
        const targetH = parent ? parent.clientHeight : cvs.clientHeight;
        // Скрытый/схлопнутый виджет не должен обнулять буфер canvas
        if (targetW < 8 || targetH < 8) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
        if (cvs.width !== Math.round(targetW * dpr) || cvs.height !== Math.round(targetH * dpr)) {
          cvs.width = Math.round(targetW * dpr);
          cvs.height = Math.round(targetH * dpr);
        }
        const ctx = cvs.getContext('2d');
        const w = cvs.width;
        const h = cvs.height;
        // Автомасштаб сетки и шрифтов под размер окна (компактный / развёрнутый PiP)
        const s = Math.min(w / 262, h / 130) || 1;

        ctx.clearRect(0, 0, w, h);

        // Сетка осциллографа
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.12)';
        ctx.lineWidth = 1 * s;
        ctx.beginPath();
        for (let y = 15 * s; y < h; y += 20 * s) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
        for (let x = 20 * s; x < w; x += 30 * s) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
        ctx.stroke();

        // Линия -40 мВ (базовая темновая деполяризация)
        const yBase40 = 22 * s;
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.4)';
        ctx.setLineDash([3 * s, 4 * s]);
        ctx.beginPath();
        ctx.moveTo(0, yBase40); ctx.lineTo(w, yBase40);
        ctx.stroke();
        ctx.setLineDash([]);

        // Линия -75 мВ (максимальная гиперполяризация)
        const yHyper75 = 72 * s;
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.4)';
        ctx.setLineDash([3 * s, 4 * s]);
        ctx.beginPath();
        ctx.moveTo(0, yHyper75); ctx.lineTo(w, yHyper75);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = `${Math.round(9 * s)}px Fira Code`;
        ctx.fillStyle = 'rgba(251, 191, 36, 0.7)';
        ctx.fillText('-40mV', 4 * s, yBase40 - 3 * s);
        ctx.fillStyle = 'rgba(0, 240, 255, 0.7)';
        ctx.fillText('-75mV', 4 * s, yHyper75 + 10 * s);

        // Кривая Vm(t)
        ctx.beginPath();
        this.vmHistory.forEach((v, i) => {
          const x = (i / (this.vmHistory.length - 1)) * w;
          // Диапазон: -40 мВ -> y=22, -75 мВ -> y=72 (масштабируется с окном)
          const y = 22 * s + (( -v - 40 ) / 35) * 50 * s;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });

        ctx.strokeStyle = this.vm < -60 ? '#00f0ff' : '#fbbf24';
        ctx.lineWidth = 2.0 * s;
        ctx.stroke();
      }

      render(ctx, camera) {
        ctx.save();

        // 1. Наружный сегмент фоторецептора (мембрана и диски)
        this.renderPhotoreceptorSegment(ctx);

        // 2. Молекулярный каскад на диске (Родопсин, Трансдуцин, ФДЭ6)
        this.renderMolecularDiscComplex(ctx);

        // 3. Плазматическая мембрана и CNG-каналы темнового тока
        this.renderCngChannelsAndIons(ctx);

        // 4. Синаптический терминал и выброс глутамата
        this.renderSynapticTerminal(ctx);

        // 5. Вспышки фотонов света
        this.renderPhotons(ctx);

        ctx.restore();
      }

      renderPhotoreceptorSegment(ctx) {
        // Контур наружного сегмента палочки (Outer Segment)
        ctx.fillStyle = 'rgba(10, 18, 32, 0.85)';
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.5)';
        ctx.lineWidth = 3;

        // Внешняя плазматическая мембрана (вертикальный цилиндр)
        const leftX = -260;
        const rightX = 260;
        const topY = -180;
        const botY = 170;

        ctx.beginPath();
        ctx.roundRect(leftX, topY, rightX - leftX, botY - topY, 18);
        ctx.fill();
        ctx.stroke();

        // Мембранные диски (стопка из 5 дисков внутри наружного сегмента)
        const discCount = 5;
        const discSpacing = 42;
        const discStart = -130;

        for (let d = 0; d < discCount; d++) {
          const dy = discStart + d * discSpacing;
          ctx.beginPath();
          ctx.roundRect(-230, dy - 8, 460, 16, 6);
          ctx.fillStyle = 'rgba(30, 41, 59, 0.8)';
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
          ctx.lineWidth = 1.2;
          ctx.fill();
          ctx.stroke();
        }

        // Подпись компартментов
        ctx.font = '11px Fira Code';
        ctx.fillStyle = 'rgba(148, 163, 184, 0.6)';
        ctx.textAlign = 'left';
        ctx.fillText('НАРУЖНЫЙ СЕГМЕНТ (OUTER SEGMENT)', leftX + 15, topY + 22);
        ctx.fillText('СТОПКА МЕМБРАННЫХ ДИСКОВ С РОДОПСИНОМ', -140, -145);
      }

      renderMolecularDiscComplex(ctx) {
        // Увеличенный активный комплекс на среднем диске (y = -46)
        const discY = -46;
        const isRhodActive = this.activeMetarhodopsin > 0.25;

        // 1. Молекула Родопсина (7-ТМ спиралей + 11-цис-ретиналь)
        const rx = -120;
        const isRhodHover = this.hoveredMolecule === 'rhodopsin';
        ctx.beginPath();
        ctx.roundRect(rx - 25, discY - 24, 50, 48, 10);
        ctx.fillStyle = isRhodActive ? 'rgba(251, 191, 36, 0.7)' : 'rgba(168, 85, 247, 0.7)';
        ctx.strokeStyle = isRhodHover ? '#ffffff' : (isRhodActive ? '#fbbf24' : '#a855f7');
        ctx.lineWidth = 2.5;
        ctx.fill();
        ctx.stroke();

        // Хромофор Ретиналь внутри кармана родопсина
        ctx.beginPath();
        if (isRhodActive) {
          // All-транс-ретиналь (прямая цепь)
          ctx.moveTo(rx - 14, discY);
          ctx.lineTo(rx + 14, discY);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 3.5;
        } else {
          // 11-цис-ретиналь (изогнутая "клюшкообразная" конформация)
          ctx.moveTo(rx - 12, discY - 8);
          ctx.lineTo(rx, discY);
          ctx.lineTo(rx + 10, discY - 10);
          ctx.strokeStyle = '#ec4899';
          ctx.lineWidth = 3.5;
        }
        ctx.stroke();

        ctx.font = '10px Inter';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(isRhodActive ? 'R* (Мета II)' : 'Родопсин', rx, discY + 34);

        // 2. G-белок Трансдуцин (Gt: альфа, бета, гамма)
        const isTransActive = this.activePde > 0.2;
        const tx = isTransActive ? -10 : -50;
        const isTransHover = this.hoveredMolecule === 'transducin';
        ctx.beginPath();
        ctx.arc(tx, discY - 14, 14, 0, Math.PI * 2);
        ctx.fillStyle = isTransActive ? 'rgba(56, 189, 248, 0.9)' : 'rgba(14, 116, 144, 0.75)';
        ctx.strokeStyle = isTransHover ? '#fff' : '#38bdf8';
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();

        ctx.font = '9px Fira Code';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(isTransActive ? 'Gα-GTP' : 'Gt-GDP', tx, discY - 11);
        ctx.font = '10px Inter';
        ctx.fillText('Трансдуцин', tx, discY + 34);

        // 3. Фосфодиэстераза-6 (ФДЭ6 / PDE6)
        const px = 80;
        const isPdeActive = this.activePde > 0.25;
        const isPdeHover = this.hoveredMolecule === 'pde6';
        ctx.beginPath();
        ctx.roundRect(px - 22, discY - 26, 44, 52, 8);
        ctx.fillStyle = isPdeActive ? 'rgba(239, 68, 68, 0.85)' : 'rgba(159, 18, 57, 0.6)';
        ctx.strokeStyle = isPdeHover ? '#fff' : (isPdeActive ? '#f43f5e' : '#fda4af');
        ctx.lineWidth = 2.5;
        ctx.fill();
        ctx.stroke();

        ctx.font = '9px Fira Code';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(isPdeActive ? 'PDE6*' : 'PDE6', px, discY);
        ctx.font = '10px Inter';
        ctx.fillText('ФДЭ6 (Катализ)', px, discY + 34);

        // 4. Гуанилилциклаза (GC, ресинтез цГМФ)
        const gcx = 180;
        ctx.beginPath();
        ctx.arc(gcx, discY, 14, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(16, 185, 129, 0.65)';
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 1.8;
        ctx.fill();
        ctx.stroke();
        ctx.font = '9px Fira Code';
        ctx.fillStyle = '#fff';
        ctx.fillText('GC', gcx, discY + 3);
        ctx.font = '10px Inter';
        ctx.fillText('Циклаза', gcx, discY + 34);

        // Стрелки каскада активации
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(rx + 28, discY - 5); ctx.lineTo(tx - 16, discY - 5);
        ctx.moveTo(tx + 16, discY - 5); ctx.lineTo(px - 24, discY - 5);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      renderCngChannelsAndIons(ctx) {
        // Плазматическая мембрана содержит cGMP-управляемые катионные каналы (CNG)
        const leftX = -260;
        const rightX = 260;
        const channelYs = [-100, 0, 100];
        const isOpen = this.cgmp > 2.2;
        const isCngHover = this.hoveredMolecule === 'cng';

        channelYs.forEach(cy => {
          [leftX, rightX].forEach((cx, idx) => {
            ctx.beginPath();
            ctx.roundRect(cx - 10, cy - 16, 20, 32, 5);
            ctx.fillStyle = isOpen ? 'rgba(0, 255, 157, 0.85)' : 'rgba(244, 63, 94, 0.7)';
            ctx.strokeStyle = isCngHover ? '#fff' : (isOpen ? '#00ff9d' : '#f43f5e');
            ctx.lineWidth = 2;
              ctx.fill();
            ctx.stroke();
    
            // Центральная пора канала (открыта/закрыта)
            ctx.beginPath();
            if (isOpen) {
              ctx.arc(cx, cy, 4, 0, Math.PI * 2);
              ctx.fillStyle = '#ffffff';
            } else {
              ctx.moveTo(cx - 4, cy - 4); ctx.lineTo(cx + 4, cy + 4);
              ctx.moveTo(cx + 4, cy - 4); ctx.lineTo(cx - 4, cy + 4);
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 2;
              ctx.stroke();
            }
            ctx.fill();
          });
        });

        // Частицы cGMP и 5'-GMP в цитозоле (4-фазный цикл: p.render — плавные фазы)
        this.cgmpParticles.forEach(p => p.render(ctx));

        // Ионы темнового тока (Na+ и Ca2+) со строгой анатомической границей (ctx.clip)
        if (isOpen) {
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(-252, -140, 504, 280, 16);
          ctx.clip(); // Гарантирует, что ионы никогда не вылетают за пределы мембраны

          this.darkCurrentIons.forEach(p => p.render(ctx));
          ctx.restore();

          // Надпись темнового тока
          ctx.font = '10px Fira Code';
          ctx.fillStyle = '#00ff9d';
          ctx.textAlign = 'center';
          ctx.fillText('ТЕМНОВОЙ ТОК (Na+ / Ca2+ INFLUX)', 0, -115);
        } else {
          ctx.font = '10px Fira Code';
          ctx.fillStyle = '#f43f5e';
          ctx.textAlign = 'center';
          ctx.fillText('CNG-КАНАЛЫ ЗАКРЫТЫ • ТОК ОСТАНОВЛЕН', 0, -115);
        }

        // Волны поглощения (фаза взаимодействия частиц с узлами)
        this.waves.forEach(w => {
          const a = Math.max(0, w.alpha);
          if (a <= 0.01) return;
          ctx.beginPath();
          ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${w.color[0]},${w.color[1]},${w.color[2]},${a * 0.75})`;
          ctx.lineWidth = 2.2 * a;
          ctx.stroke();
        });
      }

      renderSynapticTerminal(ctx) {
        // Синаптическая терминаль фоторецептора (сфероли палочек / ножки колбочек)
        const synY = 220;
        const isSynHover = this.hoveredMolecule === 'synapse';

        ctx.beginPath();
        ctx.moveTo(-160, 170);
        ctx.bezierCurveTo(-140, synY, -80, synY + 35, 0, synY + 35);
        ctx.bezierCurveTo(80, synY + 35, 140, synY, 160, 170);
        ctx.closePath();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.strokeStyle = isSynHover ? '#00f0ff' : 'rgba(168, 85, 247, 0.6)';
        ctx.lineWidth = 2.5;
        ctx.fill();
        ctx.stroke();

        // Синаптическая лента (Synaptic Ribbon)
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(-4, synY - 15, 8, 28);

        // Везикулы глутамата (4-фазный цикл: рождение -> транспорт -> поглощение -> затухание)
        const releaseRate = this.glutamateRelease;
        this.glutamateVesicles.forEach(v => v.render(ctx));

        // Подпись синапса
        ctx.font = '10.5px Inter';
        ctx.fillStyle = releaseRate > 0.1 ? '#00ff9d' : '#f43f5e';
        ctx.textAlign = 'center';
        ctx.fillText(
          releaseRate > 0.1 ? 'ПОСТОЯННЫЙ ВЫБРОС ГЛУТАМАТА (ТЕМНОТА)' : 'ВЫБРОС ГЛУТАМАТА ОСТАНОВЛЕН (СВЕТ)',
          0,
          synY + 54
        );
      }

      renderPhotons(ctx) {
        // Фотоны как 4-фазные частицы: плавные вертикальные кванты света
        this.photons.forEach(ph => {
          if (ph.alpha <= 0.01) return;
          const y = ph.pos.y;
          ctx.beginPath();
          ctx.moveTo(ph.pos.x, y - 12 * ph.scale);
          ctx.lineTo(ph.pos.x, y + 12 * ph.scale);
          ctx.strokeStyle = `rgba(251, 191, 36, ${ph.alpha})`;
          ctx.lineWidth = 2.5;
          if (ph.glow > 0.03) {
            }
          ctx.stroke();
          });
      }

      hitTestMolecule(pt) {
        if (Math.hypot(pt.x - (-120), pt.y - (-46)) < 30) return 'rhodopsin';
        if (Math.hypot(pt.x - (-30), pt.y - (-46)) < 24) return 'transducin';
        if (Math.hypot(pt.x - 80, pt.y - (-46)) < 28) return 'pde6';
        if (Math.abs(Math.abs(pt.x) - 260) < 30 && Math.abs(pt.y) < 130) return 'cng';
        if (pt.y > 180 && Math.abs(pt.x) < 140) return 'synapse';
        return null;
      }

      handlePointerDown(pt, e) {
        const mol = this.hitTestMolecule(pt);
        if (mol) {
          app.openIsolation(mol);
          return true;
        }
        return false;
      }

      handlePointerMove(pt, e) {
        const mol = this.hitTestMolecule(pt);
        if (mol !== this.hoveredMolecule) {
          this.hoveredMolecule = mol;
        }
        return false;
      }

      getTheoryContent() {
        return `
          <h3>🧬 Молекулярный каскад фототрансдукции</h3>
          <p>В темноте фоторецепторы деполяризованы (<strong>-40 мВ</strong>) благодаря постоянному <em>темновому току</em> ионов Na⁺ и Ca²⁺ через открытые cGMP-зависимые катионные каналы. В синаптическую щель непрерывно выделяется медиатор глутамат.</p>
          <div class="formula-badge">hν + 11-cis-ретиналь ➔ All-trans ➔ R* ➔ G_t (Трансдуцин) ➔ ФДЭ6 ➔ ↓цГМФ ➔ Закрытие каналов ➔ Гиперполяризация (-75 мВ) ➔ Остановка выброса глутамата</div>
          <p><strong>Коэффициент усиления:</strong> 1 поглощённый квант света активирует ~500 молекул трансдуцина, каждая из которых включает ФДЭ6, гидролизующую до 2000 молекул цГМФ в секунду. Это позволяет палочкам регистрировать единичные фотоны!</p>
          <p><strong>Зрительный цикл (RPE):</strong> All-транс-ретиналь восстанавливается в ретинол, транспортируется в пигментный эпителий, изомеризуется ферментом RPE65 обратно в 11-цис-ретиналь и возвращается в опсин.</p>
        `;
      }
    }

    // --- 6. МОДУЛЬ 3: НЕЙРОДИНАМИКА СЕТЧАТКИ, РЕЦЕПТИВНЫЕ ПОЛЯ & ЦВЕТОВОСПРИЯТИЕ ---
    class RetinalNeurodynamicsModule extends BaseVisualModule {
      constructor(state) {
        super(state);
        this.time = 0;
        this.subMode = 'layers'; // 'layers' | 'receptive' | 'color'

        // 1. Световой луч-фонарик
        // Маслянистая инерция: цель (палец) мгновенна, положение догоняет экспоненциально
        this.spotlightPos = { x: 0, y: -160 };
        this.spotlightTarget = { x: 0, y: -160 };
        this.isDraggingSpotlight = false;
        this.spotlightRadius = 38;

        // 2. Рецептивное поле ганглиозной клетки
        this.isOnCenter = true; // true: ON-center/OFF-surround; false: OFF-center/ON-surround
        this.stimulusPos = { x: 0, y: 0 };
        this.stimulusTarget = { x: 0, y: 0 };
        this.isDraggingStimulus = false;
        this.spikeFreq = 25; // Гц
        this.lateralInhibition = 0; // %
        this.spikeRaster = new Array(80).fill(0);
        this.spikeAccumulator = 0;

        // 3. Цветовосприятие (Спектр & Оппонентные каналы)
        this.wavelength = 530; // нм
        this.sActivation = 0;
        this.mActivation = 0;
        this.lActivation = 0;
        this.opponentRG = 0;
        this.opponentBY = 0;
        this.opponentLum = 0;

        // Бегущие спайки по слоям сетчатки
        this.actionPotentials = [];
        for (let i = 0; i < 30; i++) {
          this.actionPotentials.push({
            x: -280 + Math.random() * 560,
            y: 180 + Math.random() * 40,
            speed: 60 + Math.random() * 80,
            progress: Math.random()
          });
        }
      }

      onEnter() {
        document.getElementById('module3-toolbar').classList.remove('hidden');
        this.switchSubMode(this.subMode);

        // Скрываем другие модули
        document.getElementById('module1-toolbar').classList.add('hidden');
        document.getElementById('retina-preview-card').classList.add('hidden');
        document.getElementById('module2-toolbar').classList.add('hidden');
        document.getElementById('module2-oscilloscope').classList.add('hidden');
      }

      onExit() {
        document.getElementById('module3-toolbar').classList.add('hidden');
        document.getElementById('module3-receptive-card').classList.add('hidden');
        document.getElementById('module3-color-card').classList.add('hidden');
      }

      switchSubMode(mode) {
        this.subMode = mode;
        const recCard = document.getElementById('module3-receptive-card');
        const colCard = document.getElementById('module3-color-card');

        // Подсветка кнопок тулбара
        document.getElementById('btn-m3-tab-layers').classList.toggle('active', mode === 'layers');
        document.getElementById('btn-m3-tab-receptive').classList.toggle('active', mode === 'receptive');
        document.getElementById('btn-m3-tab-color').classList.toggle('active', mode === 'color');

        if (mode === 'receptive') {
          recCard.classList.remove('hidden');
          colCard.classList.add('hidden');
        } else if (mode === 'color') {
          colCard.classList.remove('hidden');
          recCard.classList.add('hidden');
        } else {
          recCard.classList.add('hidden');
          colCard.classList.add('hidden');
        }
      }

      update(dt) {
        this.time += dt;

        // Маслянистая инерция фонарика и стимула (экспоненциальное сглаживание)
        this.spotlightPos.x = damp(this.spotlightPos.x, this.spotlightTarget.x, 22, dt);
        this.spotlightPos.y = damp(this.spotlightPos.y, this.spotlightTarget.y, 22, dt);
        this.stimulusPos.x = damp(this.stimulusPos.x, this.stimulusTarget.x, 22, dt);
        this.stimulusPos.y = damp(this.stimulusPos.y, this.stimulusTarget.y, 22, dt);

        // Расчёт рецептивного поля (Куффлер: Center-Surround)
        const distFromCenter = Math.hypot(this.stimulusPos.x, this.stimulusPos.y);
        const centerRadius = 26;
        const surroundRadius = 50;

        if (this.isOnCenter) {
          if (distFromCenter < centerRadius) {
            // Свет в центре: максимальное возбуждение ON-ганглия
            this.spikeFreq = 85 + (1 - distFromCenter / centerRadius) * 45;
            this.lateralInhibition = 0;
          } else if (distFromCenter <= surroundRadius) {
            // Свет в кольце окружения: латеральное торможение через горизонтальные клетки
            this.spikeFreq = Math.max(1, 25 - ((distFromCenter - centerRadius) / (surroundRadius - centerRadius)) * 24);
            this.lateralInhibition = Math.round(((distFromCenter - centerRadius) / (surroundRadius - centerRadius)) * 100);
          } else {
            // Вне рецептивного поля: фоновая спонтанная активность
            this.spikeFreq = 25;
            this.lateralInhibition = 0;
          }
        } else {
          // OFF-центр
          if (distFromCenter < centerRadius) {
            this.spikeFreq = Math.max(1, 10 - (1 - distFromCenter / centerRadius) * 9);
            this.lateralInhibition = 85;
          } else if (distFromCenter <= surroundRadius) {
            this.spikeFreq = 95;
            this.lateralInhibition = 0;
          } else {
            this.spikeFreq = 25;
            this.lateralInhibition = 0;
          }
        }

        // Обновление растрового графика спайков (детерминированный такт — без мерцания)
        this.spikeAccumulator += this.spikeFreq * dt;
        this._rasterAcc = (this._rasterAcc || 0) + dt;
        if (this._rasterAcc >= 1 / 24) {
          this._rasterAcc = 0;
          const hasSpike = this.spikeAccumulator >= 1.0;
          if (hasSpike) this.spikeAccumulator -= 1.0;
          this.spikeRaster.push(hasSpike ? 1 : 0);
          this.spikeRaster.shift();
        }

        // Расчёт цветовых спектров колбочек (кривые поглощения по Стивенсу)
        const wl = this.wavelength;
        // S-колбочка (Blue): пик 420 нм
        this.sActivation = Math.max(0, Math.exp(-Math.pow((wl - 420) / 32, 2)));
        // M-колбочка (Green): пик 530 нм
        this.mActivation = Math.max(0, Math.exp(-Math.pow((wl - 530) / 38, 2)));
        // L-колбочка (Red): пик 560 нм
        this.lActivation = Math.max(0, Math.exp(-Math.pow((wl - 560) / 42, 2)));

        // Оппонентные каналы Геринга
        const lumTotal = this.lActivation + this.mActivation + 0.0001;
        this.opponentRG = Math.round(((this.lActivation - this.mActivation) / lumTotal) * 100);
        this.opponentBY = Math.round(((this.sActivation - (this.lActivation + this.mActivation) * 0.5) / (this.sActivation + lumTotal)) * 100);
        this.opponentLum = Math.round((lumTotal / 2.0) * 100);

        // Спайки в зрительном нерве
        const activeMultiplier = this.subMode === 'layers' && Math.abs(this.spotlightPos.x) < 80 ? 2.5 : 1.0;
        this.actionPotentials.forEach(p => {
          p.x += p.speed * dt * activeMultiplier;
          if (p.x > 320) p.x = -320;
        });

        this.updateModule3UI();
      }

      updateModule3UI() {
        if (this.subMode === 'receptive') {
          const rfSpikes = document.getElementById('val-rf-spikes');
          const rfStatus = document.getElementById('val-rf-status');
          const rfInhib = document.getElementById('val-rf-inhibition');
          if (rfSpikes) rfSpikes.textContent = `${Math.round(this.spikeFreq)} Гц`;
          if (rfInhib) rfInhib.textContent = `${this.lateralInhibition}%`;
          if (rfStatus) {
            if (this.spikeFreq > 70) rfStatus.textContent = '🔥 Залповая активация!';
            else if (this.spikeFreq < 10) rfStatus.textContent = '⛔ Латеральное торможение';
            else rfStatus.textContent = 'Фоновый спайковый ритм';
          }
          this.renderReceptiveFieldWidget();
          this.renderSpikeRaster();
        } else if (this.subMode === 'color') {
          const wlEl = document.getElementById('label-wavelength');
          const rgEl = document.getElementById('val-opponent-rg');
          const byEl = document.getElementById('val-opponent-by');
          const lumEl = document.getElementById('val-opponent-lum');

          if (wlEl) wlEl.textContent = `${this.wavelength} нм`;
          if (rgEl) {
            rgEl.textContent = `${this.opponentRG > 0 ? '+' : ''}${this.opponentRG}% ${this.opponentRG > 0 ? '(Красный)' : '(Зелёный)'}`;
            rgEl.style.color = this.opponentRG > 0 ? '#f43f5e' : '#10b981';
          }
          if (byEl) {
            byEl.textContent = `${this.opponentBY > 0 ? '+' : ''}${this.opponentBY}% ${this.opponentBY > 0 ? '(Синий)' : '(Жёлтый)'}`;
            byEl.style.color = this.opponentBY > 0 ? '#38bdf8' : '#fbbf24';
          }
          if (lumEl) lumEl.textContent = `${this.opponentLum}%`;

          this.renderConeSpectraCanvas();
        }
      }

      renderReceptiveFieldWidget() {
        const cvs = document.getElementById('canvas-receptive-field');
        if (!cvs) return;
        const { ctx, w, h, s } = fitCanvas(cvs, 105, 105);
        const cx = w / 2;
        const cy = h / 2;

        ctx.clearRect(0, 0, w, h);

        // Периферия (Surround ring)
        ctx.beginPath();
        ctx.arc(cx, cy, 46 * s, 0, Math.PI * 2);
        ctx.fillStyle = this.isOnCenter ? 'rgba(244, 63, 94, 0.25)' : 'rgba(0, 255, 157, 0.25)';
        ctx.strokeStyle = this.isOnCenter ? 'rgba(244, 63, 94, 0.7)' : 'rgba(0, 255, 157, 0.7)';
        ctx.lineWidth = 1.5 * s;
        ctx.fill();
        ctx.stroke();

        // Центр (Center circle)
        ctx.beginPath();
        ctx.arc(cx, cy, 22 * s, 0, Math.PI * 2);
        ctx.fillStyle = this.isOnCenter ? 'rgba(0, 255, 157, 0.45)' : 'rgba(244, 63, 94, 0.45)';
        ctx.strokeStyle = this.isOnCenter ? '#00ff9d' : '#f43f5e';
        ctx.lineWidth = 2 * s;
        ctx.fill();
        ctx.stroke();

        ctx.font = `${Math.round(10 * s)}px Fira Code`;
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.fillText(this.isOnCenter ? '+' : '-', cx, cy + 3 * s);
        ctx.fillText(this.isOnCenter ? '-' : '+', cx, cy - 30 * s);

        // Световой стимул (перетаскиваемый круг)
        const sx = cx + (this.stimulusPos.x / 50) * 44 * s;
        const sy = cy + (this.stimulusPos.y / 50) * 44 * s;

        ctx.beginPath();
        ctx.arc(sx, sy, 8 * s, 0, Math.PI * 2);
        ctx.fillStyle = '#fbbf24';
        ctx.fill();
      }

      renderSpikeRaster() {
        const cvs = document.getElementById('canvas-spike-raster');
        if (!cvs) return;
        const { ctx, w, h, s } = fitCanvas(cvs, 246, 26);

        ctx.clearRect(0, 0, w, h);

        ctx.strokeStyle = '#00f0ff';
        ctx.lineWidth = 1.5 * s;

        this.spikeRaster.forEach((val, i) => {
          if (val === 1) {
            const x = (i / (this.spikeRaster.length - 1)) * w;
            ctx.beginPath();
            ctx.moveTo(x, 4 * s);
            ctx.lineTo(x, h - 4 * s);
            ctx.stroke();
          }
        });
      }

      renderConeSpectraCanvas() {
        const cvs = document.getElementById('canvas-cone-spectra');
        if (!cvs) return;
        const { ctx, w, h, s } = fitCanvas(cvs, 256, 65);

        ctx.clearRect(0, 0, w, h);

        // Отрисовка кривых S, M, L
        const drawCurve = (peak, width, color) => {
          ctx.beginPath();
          for (let wl = 380; wl <= 700; wl += 3) {
            const x = ((wl - 380) / (700 - 380)) * w;
            const act = Math.exp(-Math.pow((wl - peak) / width, 2));
            const y = h - 6 * s - act * (h - 14 * s);
            if (wl === 380) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.8 * s;
          ctx.stroke();
        };

        drawCurve(420, 32, '#38bdf8'); // S-cone (Blue)
        drawCurve(530, 38, '#10b981'); // M-cone (Green)
        drawCurve(560, 42, '#f43f5e'); // L-cone (Red)

        // Вертикальная линия текущей длины волны
        const curX = ((this.wavelength - 380) / (700 - 380)) * w;
        ctx.beginPath();
        ctx.moveTo(curX, 0); ctx.lineTo(curX, h);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      render(ctx, camera) {
        ctx.save();

        // Focus & Fade Engine: каждая сцена рисуется в своём слое с плавной альфой
        if (this.subMode === 'layers') {
          this.drawLayer(ctx, 'retina-layers', c => this.renderRetinalLayersScene(c));
        } else if (this.subMode === 'receptive') {
          this.drawLayer(ctx, 'receptive', c => this.renderReceptiveFieldScene(c));
        } else if (this.subMode === 'color') {
          this.drawLayer(ctx, 'color', c => this.renderColorVisionScene(c));
        }

        ctx.restore();
      }

      // Слои Focus & Fade Engine для М3
      getLayers() {
        return ['retina-layers', 'receptive', 'color'];
      }
      getFocusCenter(key) {
        const map = {
          'retina-layers': { x: 0, y: 0 },
          receptive: { x: 0, y: 0 },
          color: { x: 0, y: -30 },
          retina: { x: 0, y: 0 }
        };
        return map[key] || { x: 0, y: 0 };
      }

      renderRetinalLayersScene(ctx) {
        // Отрисовка 10 слоёв сетчатки в разрезе
        const startY = -140;
        const layerH = 34;
        const layers = [
          { name: '1. RPE (Пигментный эпителий)', color: 'rgba(74, 4, 4, 0.85)' },
          { name: '2. Фоторецепторы (Палочки & S/M/L Колбочки)', color: 'rgba(14, 116, 144, 0.75)' },
          { name: '3. Наружная мембрана (OLM)', color: 'rgba(100, 116, 139, 0.6)' },
          { name: '4. Наружный ядерный слой (ONL)', color: 'rgba(30, 41, 59, 0.8)' },
          { name: '5. Наружный сетчатый (OPL / Синапсы)', color: 'rgba(16, 185, 129, 0.35)' },
          { name: '6. Внутренний ядерный (INL: Биполяры, Горизонтальные)', color: 'rgba(51, 65, 85, 0.8)' },
          { name: '7. Внутренний сетчатый (IPL / Синапсы)', color: 'rgba(168, 85, 247, 0.35)' },
          { name: '8. Ганглиозный слой (GCL: P- и M-клетки)', color: 'rgba(15, 23, 42, 0.9)' },
          { name: '9. Нервные волокна (NFL ➔ Зрительный нерв)', color: 'rgba(0, 240, 255, 0.25)' }
        ];

        layers.forEach((l, idx) => {
          const ly = startY + idx * layerH;
          ctx.fillStyle = l.color;
          ctx.fillRect(-320, ly, 640, layerH - 3);

          ctx.font = '10px Fira Code';
          ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
          ctx.textAlign = 'left';
          ctx.fillText(l.name, -305, ly + 20);
        });

        // Анатомические зоны: Желтое пятно (Fovea) и Слепое пятно
        ctx.strokeStyle = '#fbbf24';
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(-40, startY, 80, layers.length * layerH);
        ctx.font = '10px Inter';
        ctx.fillStyle = '#fbbf24';
        ctx.textAlign = 'center';
        ctx.fillText('Fovea (1:1 Связи)', 0, startY - 10);

        ctx.strokeStyle = '#f43f5e';
        ctx.strokeRect(180, startY, 70, layers.length * layerH);
        ctx.fillStyle = '#f43f5e';
        ctx.fillText('Слепое пятно', 215, startY - 10);
        ctx.setLineDash([]);

        // Бегущие импульсы спайков по нервным волокнам
        this.actionPotentials.forEach(p => {
          ctx.beginPath();
          ctx.arc(p.x, 150, 3, 0, Math.PI * 2);
          ctx.fillStyle = '#00f0ff';
            ctx.fill();
          });

        // Световой луч-фонарик
        const sp = this.spotlightPos;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, this.spotlightRadius, 0, Math.PI * 2);
        const spotGrad = ctx.createRadialGradient(sp.x, sp.y, 4, sp.x, sp.y, this.spotlightRadius);
        spotGrad.addColorStop(0, 'rgba(251, 191, 36, 0.95)');
        spotGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
        ctx.fillStyle = spotGrad;
        ctx.fill();

        ctx.font = '10.5px Fira Code';
        ctx.fillStyle = '#fbbf24';
        ctx.textAlign = 'center';
        ctx.fillText('💡 Луч-фонарик [Перетащите]', sp.x, sp.y - 45);
      }

      renderReceptiveFieldScene(ctx) {
        // Увеличенная интерактивная сцена рецептивного поля на весь холст
        ctx.font = '600 16px Inter';
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.fillText('СИМУЛЯТОР РЕЦЕПТИВНОГО ПОЛЯ (CENTER-SURROUND)', 0, -170);

        ctx.font = '12px Fira Code';
        ctx.fillStyle = 'rgba(148, 163, 184, 0.8)';
        ctx.fillText('Наведите стимул: центр возбуждает ON-ганглий, кольцо тормозит', 0, -145);

        const cx = 0;
        const cy = 0;

        // Внешнее кольцо (Surround)
        ctx.beginPath();
        ctx.arc(cx, cy, 140, 0, Math.PI * 2);
        ctx.fillStyle = this.isOnCenter ? 'rgba(244, 63, 94, 0.18)' : 'rgba(0, 255, 157, 0.18)';
        ctx.strokeStyle = this.isOnCenter ? 'rgba(244, 63, 94, 0.6)' : 'rgba(0, 255, 157, 0.6)';
        ctx.lineWidth = 2.5;
        ctx.fill();
        ctx.stroke();

        // Центр (Center)
        ctx.beginPath();
        ctx.arc(cx, cy, 65, 0, Math.PI * 2);
        ctx.fillStyle = this.isOnCenter ? 'rgba(0, 255, 157, 0.35)' : 'rgba(244, 63, 94, 0.35)';
        ctx.strokeStyle = this.isOnCenter ? '#00ff9d' : '#f43f5e';
        ctx.lineWidth = 3;
        ctx.fill();
        ctx.stroke();

        ctx.font = 'bold 24px Fira Code';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(this.isOnCenter ? '+' : '-', cx, cy + 8);
        ctx.fillText(this.isOnCenter ? '–' : '+', cx, cy - 90);

        // Стимул света (перетаскиваемый круг)
        const sx = this.stimulusPos.x * 2.8;
        const sy = this.stimulusPos.y * 2.8;

        ctx.beginPath();
        ctx.arc(sx, sy, 24, 0, Math.PI * 2);
        const stimGrad = ctx.createRadialGradient(sx, sy, 2, sx, sy, 24);
        stimGrad.addColorStop(0, '#ffffff');
        stimGrad.addColorStop(0.5, '#fbbf24');
        stimGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
        ctx.fillStyle = stimGrad;
        ctx.fill();

        ctx.font = '11px Fira Code';
        ctx.fillStyle = '#fbbf24';
        ctx.fillText('Световой стимул [Мышь / Тач]', sx, sy + 38);
      }

      renderColorVisionScene(ctx) {
        // Увеличенная интерактивная сцена цветовосприятия
        ctx.font = '600 16px Inter';
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.fillText('ТРЕХКОМПОНЕНТНОЕ ЗРЕНИЕ & ОППОНЕНТНАЯ ТЕОРИЯ ГЕРИНГА', 0, -170);

        // Демонстрация фотопигментов колбочек
        const cones = [
          { name: 'S-колбочка (Blue)', peak: '420 нм', act: this.sActivation, color: '#38bdf8', x: -180 },
          { name: 'M-колбочка (Green)', peak: '530 нм', act: this.mActivation, color: '#10b981', x: 0 },
          { name: 'L-колбочка (Red)', peak: '560 нм', act: this.lActivation, color: '#f43f5e', x: 180 }
        ];

        cones.forEach(c => {
          ctx.beginPath();
          ctx.roundRect(c.x - 55, -110, 110, 160, 12);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.strokeStyle = c.color;
          ctx.lineWidth = 2;
          ctx.fill();
          ctx.stroke();

          // Столбик возбуждения
          const barH = c.act * 80;
          ctx.fillStyle = c.color;
          ctx.fillRect(c.x - 25, 20 - barH, 50, barH);
  
          ctx.font = '12px Inter';
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.fillText(c.name, c.x, -85);
          ctx.font = '10px Fira Code';
          ctx.fillStyle = c.color;
          ctx.fillText(c.peak, c.x, -65);
          ctx.fillText(`${Math.round(c.act * 100)}%`, c.x, 40);
        });

        // Плашка результирующего цвета длины волны
        const curRgb = this.wavelengthToRgb(this.wavelength);
        ctx.beginPath();
        ctx.roundRect(-80, 80, 160, 44, 10);
        ctx.fillStyle = curRgb;
        ctx.fill();

        ctx.font = 'bold 13px Fira Code';
        ctx.fillStyle = this.wavelength > 520 && this.wavelength < 620 ? '#000000' : '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(`λ = ${this.wavelength} нм`, 0, 107);
      }

      wavelengthToRgb(wl) {
        let r = 0, g = 0, b = 0;
        if (wl >= 380 && wl < 440) { r = -(wl - 440) / (440 - 380); b = 1.0; }
        else if (wl >= 440 && wl < 490) { g = (wl - 440) / (490 - 440); b = 1.0; }
        else if (wl >= 490 && wl < 510) { g = 1.0; b = -(wl - 510) / (510 - 490); }
        else if (wl >= 510 && wl < 580) { r = (wl - 510) / (580 - 510); g = 1.0; }
        else if (wl >= 580 && wl < 645) { r = 1.0; g = -(wl - 645) / (645 - 580); }
        else if (wl >= 645 && wl <= 700) { r = 1.0; }
        return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
      }

      handlePointerDown(pt, e) {
        if (this.subMode === 'layers') {
          const dSpot = Math.hypot(pt.x - this.spotlightPos.x, pt.y - this.spotlightPos.y);
          if (dSpot < this.spotlightRadius + 20) {
            this.isDraggingSpotlight = true;
            return true;
          }
        } else if (this.subMode === 'receptive') {
          const sx = this.stimulusPos.x * 2.8;
          const sy = this.stimulusPos.y * 2.8;
          if (Math.hypot(pt.x - sx, pt.y - sy) < 40) {
            this.isDraggingStimulus = true;
            return true;
          }
        }
        return false;
      }

      handlePointerMove(pt, e) {
        if (this.isDraggingSpotlight && this.subMode === 'layers') {
          this.spotlightTarget.x = Math.max(-300, Math.min(300, pt.x));
          this.spotlightTarget.y = Math.max(-180, Math.min(160, pt.y));
          return true;
        } else if (this.isDraggingStimulus && this.subMode === 'receptive') {
          this.stimulusTarget.x = Math.max(-50, Math.min(50, pt.x / 2.8));
          this.stimulusTarget.y = Math.max(-50, Math.min(50, pt.y / 2.8));
          return true;
        }
        return false;
      }

      handlePointerUp(pt, e) {
        this.isDraggingSpotlight = false;
        this.isDraggingStimulus = false;
        return false;
      }

      getTheoryContent() {
        return `
          <h3>⚡ Нейродинамика сетчатки и цветовое зрение</h3>
          <p>Сетчатка человека осуществляет первичную цифровую фильтрацию зрительной информации до её поступления в мозг:</p>
          <ul>
            <li><strong>Латеральное торможение (Куффлер):</strong> Горизонтальные клетки связывают соседние фоторецепторы и вычитают фоновую освещенность, формируя концентрические <em>ON/OFF-рецептивные поля</em>. Это позволяет реагировать на перепады яркости (границы и контраст), а не на абсолютный уровень света.</li>
            <li><strong>Трехкомпонентная теория Юнга-Гельмгольца:</strong> В сетчатке работают 3 типа колбочек: <strong>S</strong> (синие, 420 нм), <strong>M</strong> (зелёные, 530 нм) и <strong>L</strong> (красные, 560 нм).</li>
            <li><strong>Оппонентная теория Геринга:</strong> На уровне ганглиозных клеток и латерального коленчатого тела (LGN) сигналы колбочек перекодируются в три независимых канала: Красный-Зелёный (L-M), Синий-Жёлтый (S-(L+M)) и Яркостный (L+M).</li>
          </ul>
        `;
      }
    }

    // --- 7. МОДУЛЬ 4: ПРОВОДНИКОВЫЙ И ЦЕНТРАЛЬНЫЙ ОТДЕЛЫ (ХИАЗМА, ЛКТ, V1-V5) ---
    class VisualPathwaysModule extends BaseVisualModule {
      constructor(state) {
        super(state);
        this.time = 0;
        this.subMode = 'pathways'; // 'pathways' | 'hubel' | 'streams'

        // Стимулы в полях зрения
        this.leftStimulusActive = true;
        this.rightStimulusActive = true;
        this.stimulusLeft = { x: -140, y: -210 };
        this.stimulusRight = { x: 140, y: -210 };
        // Маслянистая инерция стимулов (цель мгновенна, положение догоняет экспоненциально)
        this.stimulusLeftTarget = { x: -140, y: -210 };
        this.stimulusRightTarget = { x: 140, y: -210 };
        this.isDraggingLeftStim = false;
        this.isDraggingRightStim = false;

        // Эксперимент Хьюбела-Визела (кора V1)
        this.hubelAngle = 45; // градусы (0..180)
        this.preferredAngle = 45; // предпочтительная ориентация простой клетки
        this.tuningWidth = 18; // ширина настройки (градусы)
        this.hubelSpikes = 95; // Гц
        this.autoRotateHubel = false;
        this.hubelRaster = new Array(70).fill(0);
        this.hubelSpikeAccum = 0;

        // Потоки V1-V5
        this.dorsalPulse = 0;
        this.ventralPulse = 0;

        // Бегущие потенциалы действия по проводящим путям
        this.impulses = [];
        for (let i = 0; i < 48; i++) {
          this.impulses.push({
            tract: i % 4, // 0: левое поле->правое V1 (носовые левого), 1: левое поле->правое V1 (височные правого), 2: правое поле->левое V1 (носовые правого), 3: правое поле->левое V1 (височные левого)
            progress: Math.random(),
            speed: 0.35 + Math.random() * 0.3
          });
        }

        this.hoveredNode = null;
      }

      onEnter() {
        document.getElementById('module4-toolbar').classList.remove('hidden');
        this.switchSubMode(this.subMode);

        // Скрываем другие модули
        ['module1-toolbar', 'retina-preview-card', 'module2-toolbar', 'module2-oscilloscope', 'module3-toolbar', 'module3-receptive-card', 'module3-color-card'].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.classList.add('hidden');
        });
      }

      onExit() {
        document.getElementById('module4-toolbar').classList.add('hidden');
        document.getElementById('module4-hubel-card').classList.add('hidden');
        document.getElementById('module4-pathways-card').classList.add('hidden');
      }

      switchSubMode(mode) {
        this.subMode = mode;
        const hubelCard = document.getElementById('module4-hubel-card');
        const pathCard = document.getElementById('module4-pathways-card');
        const stimGroup = document.getElementById('group-m4-stimulus-controls');

        document.getElementById('btn-m4-tab-pathways').classList.toggle('active', mode === 'pathways');
        document.getElementById('btn-m4-tab-hubel').classList.toggle('active', mode === 'hubel');
        document.getElementById('btn-m4-tab-streams').classList.toggle('active', mode === 'streams');

        if (mode === 'hubel') {
          hubelCard.classList.remove('hidden');
          pathCard.classList.add('hidden');
          if (stimGroup) stimGroup.style.display = 'none';
        } else {
          hubelCard.classList.add('hidden');
          pathCard.classList.remove('hidden');
          if (stimGroup) stimGroup.style.display = 'flex';
        }
      }

      update(dt) {
        this.time += dt;

        // Маслянистая инерция стимулов в полях зрения (экспоненциальное сглаживание)
        this.stimulusLeft.x = damp(this.stimulusLeft.x, this.stimulusLeftTarget.x, 22, dt);
        this.stimulusLeft.y = damp(this.stimulusLeft.y, this.stimulusLeftTarget.y, 22, dt);
        this.stimulusRight.x = damp(this.stimulusRight.x, this.stimulusRightTarget.x, 22, dt);
        this.stimulusRight.y = damp(this.stimulusRight.y, this.stimulusRightTarget.y, 22, dt);

        // Авто-вращение полоски Хьюбела-Визела
        if (this.autoRotateHubel && this.subMode === 'hubel') {
          this.hubelAngle = (this.hubelAngle + dt * 25) % 180;
          const slider = document.getElementById('slider-hubel-angle');
          if (slider) slider.value = Math.round(this.hubelAngle);
        }

        // Расчёт отклика простой клетки коры V1 (Гауссова ориентационная кривая)
        let diff = Math.abs(this.hubelAngle - this.preferredAngle);
        if (diff > 90) diff = 180 - diff;
        const responseFactor = Math.exp(-Math.pow(diff / this.tuningWidth, 2));
        this.hubelSpikes = 8 + responseFactor * 92; // от 8 Гц (спонтанный фон) до 100 Гц

        // Накопитель спайков для растра
        this.hubelSpikeAccum += this.hubelSpikes * dt;
        this._hubelRasterAcc = (this._hubelRasterAcc || 0) + dt;
        if (this._hubelRasterAcc >= 1 / 24) {
          this._hubelRasterAcc = 0;
          const isSpike = this.hubelSpikeAccum >= 1.0;
          if (isSpike) this.hubelSpikeAccum -= 1.0;
          this.hubelRaster.push(isSpike ? 1 : 0);
          this.hubelRaster.shift();
        }

        // Движение импульсов по проводящим путям
        this.impulses.forEach(p => {
          p.progress += dt * p.speed;
          if (p.progress > 1.0) p.progress = 0;
        });

        // Пульсация корковых потоков
        this.dorsalPulse = (this.dorsalPulse + dt * 0.8) % 1.0;
        this.ventralPulse = (this.ventralPulse + dt * 0.7) % 1.0;

        this.updateModule4UI();
      }

      updateModule4UI() {
        if (this.subMode === 'hubel') {
          const angleLabel = document.getElementById('label-hubel-angle');
          const spikesVal = document.getElementById('val-hubel-spikes');
          const statusVal = document.getElementById('val-hubel-status');

          if (angleLabel) angleLabel.textContent = `θ = ${Math.round(this.hubelAngle)}°`;
          if (spikesVal) spikesVal.textContent = `${Math.round(this.hubelSpikes)} Гц`;
          if (statusVal) {
            if (this.hubelSpikes > 75) {
              statusVal.textContent = '🔥 Залповый ответ нейрона';
              statusVal.style.color = 'var(--green-bio)';
            } else if (this.hubelSpikes < 20) {
              statusVal.textContent = '⛔ Вне оптимума (тишина)';
              statusVal.style.color = 'var(--rose-action)';
            } else {
              statusVal.textContent = 'Умеренное возбуждение';
              statusVal.style.color = 'var(--cyan-glow)';
            }
          }
          this.renderHubelTuningCurve();
        }
      }

      renderHubelTuningCurve() {
        const cvs = document.getElementById('canvas-hubel-tuning');
        if (!cvs) return;
        const parent = cvs.parentElement;
        const targetW = parent ? parent.clientWidth : cvs.clientWidth;
        const targetH = parent ? parent.clientHeight : cvs.clientHeight;
        // Скрытый/схлопнутый виджет не должен обнулять буфер canvas
        if (targetW < 8 || targetH < 8) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
        if (cvs.width !== Math.round(targetW * dpr) || cvs.height !== Math.round(targetH * dpr)) {
          cvs.width = Math.round(targetW * dpr);
          cvs.height = Math.round(targetH * dpr);
        }
        const ctx = cvs.getContext('2d');
        const w = cvs.width;
        const h = cvs.height;

        ctx.clearRect(0, 0, w, h);

        // Сетка
        ctx.strokeStyle = 'rgba(168, 85, 247, 0.15)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = 30; x < w; x += 40) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
        for (let y = 15; y < h; y += 20) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
        ctx.stroke();

        // Кривая настройки Хьюбела-Визела
        ctx.beginPath();
        for (let a = 0; a <= 180; a += 2) {
          const x = (a / 180) * w;
          let diff = Math.abs(a - this.preferredAngle);
          if (diff > 90) diff = 180 - diff;
          const resp = Math.exp(-Math.pow(diff / this.tuningWidth, 2));
          const y = h - 6 - resp * (h - 14);
          if (a === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = '#a855f7';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Маркер текущего угла
        const curX = (this.hubelAngle / 180) * w;
        ctx.beginPath();
        ctx.moveTo(curX, 0); ctx.lineTo(curX, h);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      render(ctx, camera) {
        ctx.save();

        if (this.subMode === 'pathways') {
          this.drawLayer(ctx, 'pathways', c => this.renderVisualPathwaysScene(c));
        } else if (this.subMode === 'hubel') {
          this.drawLayer(ctx, 'hubel', c => this.renderHubelExperimentScene(c));
        } else if (this.subMode === 'streams') {
          this.drawLayer(ctx, 'streams', c => this.renderCorticalStreamsScene(c));
        }

        ctx.restore();
      }

      // Слои Focus & Fade Engine для М4
      getLayers() {
        return ['pathways', 'hubel', 'streams'];
      }
      // Узлы тракта -> слой-владелец
      getFocusLayer(organKey) {
        const map = {
          chiasma: 'pathways', lgn: 'pathways', colliculi: 'pathways', v1: 'pathways',
          dorsal: 'streams', ventral: 'streams'
        };
        return map[organKey] || null;
      }
      getFocusCenter(key) {
        const map = {
          pathways: { x: 0, y: 0 }, hubel: { x: 0, y: 0 }, streams: { x: 0, y: -40 },
          chiasma: { x: 0, y: -25 }, lgn: { x: 90, y: 55 }, colliculi: { x: 0, y: 48 },
          v1: { x: 55, y: 200 }, dorsal: { x: -190, y: 70 }, ventral: { x: 190, y: 70 }
        };
        return map[key] || { x: 0, y: 0 };
      }

      renderVisualPathwaysScene(ctx) {
        // 1. Поля зрения (Visual Hemifields) вверху
        this.renderVisualFields(ctx);

        // 2. Глазные яблоки (вид сверху, левый и правый глаз)
        this.renderEyesTopView(ctx);

        // 3. Зрительные нервы, хиазма и зрительные тракты
        this.renderNervesAndChiasm(ctx);

        // 4. ЛКТ таламуса и верхние холмики
        this.renderThalamicNuclei(ctx);

        // 5. Зрительная лучистость Грациоле и кора V1
        this.renderOpticRadiationAndV1(ctx);

        // 6. Потенциалы действия, бегущие по путям
        this.renderActionPotentials(ctx);
      }

      renderVisualFields(ctx) {
        // Левое поле (синее) и правое поле (оранжевое)
        const topY = -230;
        const botY = -150;

        // Левое полуполе
        ctx.beginPath();
        ctx.moveTo(-240, topY); ctx.lineTo(0, topY); ctx.lineTo(-100, -110); ctx.lineTo(-240, -110);
        ctx.closePath();
        ctx.fillStyle = this.leftStimulusActive ? 'rgba(0, 240, 255, 0.08)' : 'rgba(255, 255, 255, 0.02)';
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.4)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fill();

        // Правое полуполе
        ctx.beginPath();
        ctx.moveTo(0, topY); ctx.lineTo(240, topY); ctx.lineTo(240, -110); ctx.lineTo(100, -110);
        ctx.closePath();
        ctx.fillStyle = this.rightStimulusActive ? 'rgba(251, 191, 36, 0.08)' : 'rgba(255, 255, 255, 0.02)';
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.4)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fill();

        ctx.font = '10px Fira Code';
        ctx.fillStyle = '#00f0ff';
        ctx.textAlign = 'center';
        ctx.fillText('ЛЕВОЕ ПОЛЕ ЗРЕНИЯ', -120, topY - 10);

        ctx.fillStyle = '#fbbf24';
        ctx.fillText('ПРАВОЕ ПОЛЕ ЗРЕНИЯ', 120, topY - 10);

        // Светящиеся маркеры стимулов в полях
        if (this.leftStimulusActive) {
          ctx.beginPath();
          ctx.arc(this.stimulusLeft.x, this.stimulusLeft.y, 10, 0, Math.PI * 2);
          ctx.fillStyle = '#00f0ff';
            ctx.fill();
          }

        if (this.rightStimulusActive) {
          ctx.beginPath();
          ctx.arc(this.stimulusRight.x, this.stimulusRight.y, 10, 0, Math.PI * 2);
          ctx.fillStyle = '#fbbf24';
          ctx.fill();
          }
      }

      renderEyesTopView(ctx) {
        // Левый и правый глаз (вид сверху горизонтального среза)
        const eyeY = -110;
        const eyeRadius = 32;

        [-100, 100].forEach((eyeX, idx) => {
          const isLeftEye = idx === 0;

          // Склера
          ctx.beginPath();
          ctx.arc(eyeX, eyeY, eyeRadius, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.strokeStyle = 'rgba(226, 232, 240, 0.5)';
          ctx.lineWidth = 2.5;
          ctx.fill();
          ctx.stroke();

          // Роговица впереди (y = eyeY - eyeRadius)
          ctx.beginPath();
          ctx.arc(eyeX, eyeY - 24, 18, -0.75 * Math.PI, -0.25 * Math.PI);
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 3;
          ctx.stroke();

          // Хрусталик
          ctx.beginPath();
          ctx.ellipse(eyeX, eyeY - 14, 10, 4, 0, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(186, 230, 253, 0.7)';
          ctx.fill();

          // Сетчатка разделена на височную (Temporal) и носовую (Nasal) половины
          // В левом глазу: височная слева (x < eyeX), носовая справа (x > eyeX)
          // В правом глазу: носовая слева (x < eyeX), височная справа (x > eyeX)
          if (isLeftEye) {
            // Височная сетчатка левого глаза (воспринимает правое поле -> оранжевый цвет)
            ctx.beginPath();
            ctx.arc(eyeX, eyeY, eyeRadius - 3, 0.5 * Math.PI, 1.5 * Math.PI);
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 3.5;
            ctx.stroke();

            // Носовая сетчатка левого глаза (воспринимает левое поле -> синий цвет)
            ctx.beginPath();
            ctx.arc(eyeX, eyeY, eyeRadius - 3, -0.5 * Math.PI, 0.5 * Math.PI);
            ctx.strokeStyle = '#00f0ff';
            ctx.lineWidth = 3.5;
            ctx.stroke();
          } else {
            // Носовая сетчатка правого глаза (воспринимает правое поле -> оранжевый цвет)
            ctx.beginPath();
            ctx.arc(eyeX, eyeY, eyeRadius - 3, 0.5 * Math.PI, 1.5 * Math.PI);
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 3.5;
            ctx.stroke();

            // Височная сетчатка правого глаза (воспринимает левое поле -> синий цвет)
            ctx.beginPath();
            ctx.arc(eyeX, eyeY, eyeRadius - 3, -0.5 * Math.PI, 0.5 * Math.PI);
            ctx.strokeStyle = '#00f0ff';
            ctx.lineWidth = 3.5;
            ctx.stroke();
          }
        });
      }

      renderNervesAndChiasm(ctx) {
        // Зрительный перекрёст (Chiasma opticum) в центре (0, -25)
        const isChiasmHov = this.hoveredNode === 'chiasma';
        const chiasmX = 0;
        const chiasmY = -25;

        // 1. Зрительные нервы (N. opticus) от задних полюсов глаз к хиазме
        ctx.lineWidth = 2.5;

        // Траектории волокон:
        // Траектория A: Левое поле -> Синий тракт
        // - Носовые волокна левого глаза (x=-80, y=-85) перекрещиваются в хиазме и идут в Правый зрительный тракт!
        ctx.beginPath();
        ctx.moveTo(-85, -85);
        ctx.bezierCurveTo(-40, -50, -15, -25, chiasmX, chiasmY);
        ctx.bezierCurveTo(20, -10, 50, 10, 85, 45); // продолжается в правый зрительный тракт
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.85)';
        ctx.stroke();

        // - Височные волокна правого глаза (x=120, y=-85) НЕ перекрещиваются, идут ипсилатерально в Правый тракт!
        ctx.beginPath();
        ctx.moveTo(115, -85);
        ctx.bezierCurveTo(95, -55, 80, -25, 75, -5);
        ctx.bezierCurveTo(75, 15, 80, 30, 95, 45);
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.85)';
        ctx.stroke();

        // Траектория B: Правое поле -> Оранжевый тракт
        // - Носовые волокна правого глаза (x=85, y=-85) перекрещиваются в хиазме и идут в Левый зрительный тракт!
        ctx.beginPath();
        ctx.moveTo(85, -85);
        ctx.bezierCurveTo(40, -50, 15, -25, chiasmX, chiasmY);
        ctx.bezierCurveTo(-20, -10, -50, 10, -85, 45); // продолжается в левый зрительный тракт
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.stroke();

        // - Височные волокна левого глаза (x=-120, y=-85) НЕ перекрещиваются, идут ипсилатерально в Левый тракт!
        ctx.beginPath();
        ctx.moveTo(-115, -85);
        ctx.bezierCurveTo(-95, -55, -80, -25, -75, -5);
        ctx.bezierCurveTo(-75, 15, -80, 30, -95, 45);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.stroke();

        // Оболочка Хиазмы (кликабельная)
        ctx.beginPath();
        ctx.ellipse(chiasmX, chiasmY, 18, 12, 0, 0, Math.PI * 2);
        ctx.fillStyle = isChiasmHov ? 'rgba(0, 240, 255, 0.4)' : 'rgba(15, 23, 42, 0.7)';
        ctx.strokeStyle = isChiasmHov ? '#00f0ff' : 'rgba(255, 255, 255, 0.4)';
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();

        ctx.font = '10px Inter';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText('Хиазма', chiasmX, chiasmY + 3);
      }

      renderThalamicNuclei(ctx) {
        // Латеральные коленчатые тела (ЛКТ / CGL) таламуса: левое (-90, 55) и правое (90, 55)
        const isLgnHov = this.hoveredNode === 'lgn';
        const isCollicHov = this.hoveredNode === 'colliculi';

        // 1. Верхние холмики четверохолмия (Colliculi superiores) в центре (±30, 48)
        [-30, 30].forEach(cx => {
          ctx.beginPath();
          ctx.arc(cx, 48, 12, 0, Math.PI * 2);
          ctx.fillStyle = isCollicHov ? 'rgba(0, 255, 157, 0.6)' : 'rgba(16, 185, 129, 0.4)';
          ctx.strokeStyle = isCollicHov ? '#00ff9d' : '#10b981';
          ctx.lineWidth = 1.8;
          ctx.fill();
          ctx.stroke();
        });

        ctx.font = '9px Fira Code';
        ctx.fillStyle = '#6ee7b7';
        ctx.textAlign = 'center';
        ctx.fillText('Верхние холмики (Саккады)', 0, 72);

        // 2. Латеральные коленчатые тела (ЛКТ) с 6-слойной структурой
        [-90, 90].forEach((lx, idx) => {
          const isLeftLgn = idx === 0;

          ctx.beginPath();
          ctx.roundRect(lx - 22, 38, 44, 36, 8);
          ctx.fillStyle = isLgnHov ? 'rgba(168, 85, 247, 0.55)' : 'rgba(15, 23, 42, 0.85)';
          ctx.strokeStyle = isLgnHov ? '#a855f7' : (isLeftLgn ? '#fbbf24' : '#00f0ff');
          ctx.lineWidth = 2.2;
          ctx.fill();
          ctx.stroke();
  
          // Прорисовка микрослоев ЛКТ (1-2 Магно, 3-6 Парво)
          for (let s = 1; s <= 4; s++) {
            ctx.beginPath();
            ctx.moveTo(lx - 16, 42 + s * 6);
            ctx.lineTo(lx + 16, 42 + s * 6);
            ctx.strokeStyle = s <= 2 ? 'rgba(255, 255, 255, 0.4)' : 'rgba(255, 255, 255, 0.2)';
            ctx.lineWidth = 1;
            ctx.stroke();
          }

          ctx.font = '10px Inter';
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.fillText('ЛКТ (CGL)', lx, 60);
        });
      }

      renderOpticRadiationAndV1(ctx) {
        // Зрительная лучистость Грациоле (Radiatio optica) и кора V1
        const isV1Hov = this.hoveredNode === 'v1';

        // 1. Пучки Грациоле (веер волокон от ЛКТ к затылочной коре)
        ctx.lineWidth = 2.0;

        // Левая зрительная лучистость (оранжевая, правое поле зрения)
        ctx.beginPath();
        ctx.moveTo(-90, 74);
        ctx.bezierCurveTo(-150, 110, -130, 150, -70, 190);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.7)';
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(-80, 74);
        ctx.bezierCurveTo(-110, 115, -95, 155, -45, 190);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.7)';
        ctx.stroke();

        // Правая зрительная лучистость (синяя, левое поле зрения)
        ctx.beginPath();
        ctx.moveTo(90, 74);
        ctx.bezierCurveTo(150, 110, 130, 150, 70, 190);
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.7)';
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(80, 74);
        ctx.bezierCurveTo(110, 115, 95, 155, 45, 190);
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.7)';
        ctx.stroke();

        // 2. Первичная зрительная кора V1 (Шпорная борозда, поле 17 Бродмана)
        const v1Y = 200;

        [-55, 55].forEach((vx, idx) => {
          const isLeftV1 = idx === 0;

          ctx.beginPath();
          ctx.ellipse(vx, v1Y, 40, 18, (isLeftV1 ? -1 : 1) * 0.25, 0, Math.PI * 2);
          ctx.fillStyle = isV1Hov ? 'rgba(168, 85, 247, 0.65)' : 'rgba(15, 23, 42, 0.88)';
          ctx.strokeStyle = isV1Hov ? '#ffffff' : (isLeftV1 ? '#fbbf24' : '#00f0ff');
          ctx.lineWidth = 2.5;
          ctx.fill();
          ctx.stroke();
  
          ctx.font = '11px Inter';
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.fillText(isLeftV1 ? 'V1 (Левое)' : 'V1 (Правое)', vx, v1Y + 4);
        });

        ctx.font = '9.5px Fira Code';
        ctx.fillStyle = 'rgba(148, 163, 184, 0.8)';
        ctx.textAlign = 'center';
        ctx.fillText('Поле 17 Бродмана (Стриарная кора)', 0, v1Y + 32);
      }

      bezierPoint(p0, p1, p2, p3, t) {
        const u = 1 - t;
        const tt = t * t;
        const uu = u * u;
        const uuu = uu * u;
        const ttt = tt * t;
        return {
          x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
          y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y
        };
      }

      renderActionPotentials(ctx) {
        // Частицы спайков, движущиеся строго по кривым Безье анатомических трактов
        this.impulses.forEach(p => {
          const t = p.progress;
          let pt = { x: 0, y: 0 }, color = '#00f0ff';

          if (p.tract === 0 && this.leftStimulusActive) {
            // Левое поле: носовой перекрест (левый глаз -> хиазма -> правый ЛКТ -> правая кора V1)
            color = '#00f0ff';
            if (t < 0.5) {
              const u = t / 0.5;
              pt = this.bezierPoint(
                { x: -85, y: -85 }, { x: -40, y: -50 }, { x: -15, y: -25 }, { x: 0, y: -25 },
                u
              );
            } else {
              const u = (t - 0.5) / 0.5;
              pt = this.bezierPoint(
                { x: 0, y: -25 }, { x: 20, y: -10 }, { x: 50, y: 10 }, { x: 85, y: 45 },
                u
              );
            }
          } else if (p.tract === 1 && this.leftStimulusActive) {
            // Левое поле: височные волокна правого глаза (ипсилатерально в правый тракт)
            color = '#00f0ff';
            if (t < 0.5) {
              const u = t / 0.5;
              pt = this.bezierPoint(
                { x: 115, y: -85 }, { x: 95, y: -55 }, { x: 80, y: -25 }, { x: 75, y: -5 },
                u
              );
            } else {
              const u = (t - 0.5) / 0.5;
              pt = this.bezierPoint(
                { x: 75, y: -5 }, { x: 75, y: 15 }, { x: 80, y: 30 }, { x: 95, y: 45 },
                u
              );
            }
          } else if (p.tract === 2 && this.rightStimulusActive) {
            // Правое поле: носовой перекрест (правый глаз -> хиазма -> левый ЛКТ -> левая кора V1)
            color = '#fbbf24';
            if (t < 0.5) {
              const u = t / 0.5;
              pt = this.bezierPoint(
                { x: 85, y: -85 }, { x: 40, y: -50 }, { x: 15, y: -25 }, { x: 0, y: -25 },
                u
              );
            } else {
              const u = (t - 0.5) / 0.5;
              pt = this.bezierPoint(
                { x: 0, y: -25 }, { x: -20, y: -10 }, { x: -50, y: 10 }, { x: -85, y: 45 },
                u
              );
            }
          } else if (p.tract === 3 && this.rightStimulusActive) {
            // Правое поле: височные волокна левого глаза (ипсилатерально в левый тракт)
            color = '#fbbf24';
            if (t < 0.5) {
              const u = t / 0.5;
              pt = this.bezierPoint(
                { x: -115, y: -85 }, { x: -95, y: -55 }, { x: -80, y: -25 }, { x: -75, y: -5 },
                u
              );
            } else {
              const u = (t - 0.5) / 0.5;
              pt = this.bezierPoint(
                { x: -75, y: -5 }, { x: -75, y: 15 }, { x: -80, y: 30 }, { x: -95, y: 45 },
                u
              );
            }
          } else {
            return;
          }

          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2.8, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
          });
      }

      renderHubelExperimentScene(ctx) {
        // Увеличенная интерактивная сцена эксперимента Хьюбела и Визела
        ctx.font = '600 16px Inter';
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.fillText('ЭКСПЕРИМЕНТ ХЬЮБЕЛА И ВИЗЕЛА: ОРИЕНТАЦИОННАЯ КОЛОНКА V1', 0, -170);

        ctx.font = '12px Fira Code';
        ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
        ctx.fillText('Поворачивайте угол световой полоски: простая клетка настроена на θ = 45°', 0, -145);

        // Рецептивное поле простой клетки (Simple Cell) в коре V1
        const cx = 0, cy = 0;
        const rad = (this.hubelAngle * Math.PI) / 180;

        ctx.save();
        ctx.translate(cx, cy);

        // Фоновое рецептивное поле: вытянутая зона с центральной зоной (+) и боковыми (-)
        ctx.rotate((this.preferredAngle * Math.PI) / 180);

        // Боковые зоны торможения (-)
        ctx.fillStyle = 'rgba(244, 63, 94, 0.25)';
        ctx.fillRect(-70, -60, 140, 32);
        ctx.fillRect(-70, 28, 140, 32);

        // Центральная зона возбуждения (+)
        ctx.fillStyle = 'rgba(0, 255, 157, 0.35)';
        ctx.fillRect(-70, -28, 140, 56);

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-70, -60, 140, 120);

        ctx.font = 'bold 16px Fira Code';
        ctx.fillStyle = '#00ff9d';
        ctx.fillText('+', 0, 5);
        ctx.fillStyle = '#fb7185';
        ctx.fillText('–', 0, -42);
        ctx.fillText('–', 0, 50);

        ctx.restore();

        // Световой щелевой стимул (полоска света с углом this.hubelAngle)
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rad);

        const slitGrad = ctx.createLinearGradient(0, -65, 0, 65);
        slitGrad.addColorStop(0, 'rgba(251, 191, 36, 0.2)');
        slitGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.95)');
        slitGrad.addColorStop(1, 'rgba(251, 191, 36, 0.2)');

        ctx.beginPath();
        ctx.roundRect(-8, -75, 16, 150, 4);
        ctx.fillStyle = slitGrad;
        ctx.fill();

        ctx.restore();

        // Осциллографический растр спайков внизу сцены
        ctx.font = '11px Fira Code';
        ctx.fillStyle = '#00f0ff';
        ctx.fillText(`Потенциалы действия нейрона V1: ${Math.round(this.hubelSpikes)} Гц`, 0, 130);

        const rw = 280;
        const rx = -rw / 2;
        ctx.fillStyle = '#020408';
        ctx.fillRect(rx, 145, rw, 34);
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.3)';
        ctx.strokeRect(rx, 145, rw, 34);

        ctx.strokeStyle = '#00f0ff';
        ctx.lineWidth = 1.5;
        this.hubelRaster.forEach((val, i) => {
          if (val === 1) {
            const sx = rx + (i / (this.hubelRaster.length - 1)) * rw;
            ctx.beginPath();
            ctx.moveTo(sx, 149);
            ctx.lineTo(sx, 175);
            ctx.stroke();
          }
        });
      }

      renderCorticalStreamsScene(ctx) {
        // Визуализация разделения на Дорсальный («Где?») и Вентральный («Что?») потоки
        ctx.font = '600 16px Inter';
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.fillText('ДВА ПОТОКА ЗРИТЕЛЬНОЙ КОРЫ: ДОРСАЛЬНЫЙ («ГДЕ?») И ВЕНТРАЛЬНЫЙ («ЧТО?»)', 0, -170);

        // 1. ПРОВОДЯЩИЕ ПОТОКИ (АКСОНЫ) РИСУЮТСЯ ПОД УЗЛАМИ С БЕСШОВНОЙ СТЫКОВКОЙ:
        //    линии начинаются строго от контура фигур и плавно затухают у стыка
        //    (никаких «наложенных прямоугольников» поверх квадратов узлов).
        // Дорсальный поток: от левого края V1 (-45, -90) к верхнему центру Дорсального узла (-190, 40)
        SeamHelpers.strokeSeamCurve(ctx,
          { x: -45, y: -90 }, { x: -140, y: -90 }, { x: -180, y: -15 }, { x: -190, y: 40 },
          [0, 255, 157], { trimStart: 0.045, trimEnd: 0.09, fade: 0.3, width: 3.5 });
        // Мягкое свечение под линией (без резких прямоугольников)
        ctx.save();
        ctx.globalAlpha = 0.35;
        SeamHelpers.strokeSeamCurve(ctx,
          { x: -45, y: -90 }, { x: -140, y: -90 }, { x: -180, y: -15 }, { x: -190, y: 40 },
          [0, 255, 157], { trimStart: 0.045, trimEnd: 0.09, fade: 0.42, width: 8 });
        ctx.restore();

        // Вентральный поток: от правого края V1 (45, -90) к верхнему центру Вентрального узла (190, 40)
        SeamHelpers.strokeSeamCurve(ctx,
          { x: 45, y: -90 }, { x: 140, y: -90 }, { x: 180, y: -15 }, { x: 190, y: 40 },
          [244, 63, 94], { trimStart: 0.045, trimEnd: 0.09, fade: 0.3, width: 3.5 });
        ctx.save();
        ctx.globalAlpha = 0.35;
        SeamHelpers.strokeSeamCurve(ctx,
          { x: 45, y: -90 }, { x: 140, y: -90 }, { x: 180, y: -15 }, { x: 190, y: 40 },
          [244, 63, 94], { trimStart: 0.045, trimEnd: 0.09, fade: 0.42, width: 8 });
        ctx.restore();

        // 2. УЗЛЫ С ПЛОТНОЙ НЕПРОЗРАЧНОЙ ПОДЛОЖКОЙ (исключает просвечивание линий)
        // Кора V1
        ctx.beginPath();
        ctx.roundRect(-45, -112, 90, 45, 8);
        ctx.fillStyle = '#06090e';
        ctx.fill();
        ctx.fillStyle = 'rgba(168, 85, 247, 0.75)';
        ctx.strokeStyle = '#a855f7';
        ctx.lineWidth = 2.2;
        ctx.fill();
        ctx.stroke();

        ctx.font = '12px Inter';
        ctx.fillStyle = '#fff';
        ctx.fillText('Кора V1 (Поле 17)', 0, -86);

        // Дорсальный узел (Dorsal: V5 / MT, Теменная кора)
        ctx.beginPath();
        ctx.roundRect(-250, 40, 120, 60, 10);
        ctx.fillStyle = '#06090e';
        ctx.fill();
        ctx.fillStyle = 'rgba(16, 185, 129, 0.85)';
        ctx.strokeStyle = '#00ff9d';
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();

        // Порт стыковки на контуре
        ctx.beginPath();
        ctx.arc(-190, 40, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#00ff9d';
        ctx.fill();

        ctx.font = '12px Inter';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('ДОРСАЛЬНЫЙ («ГДЕ?»)', -190, 65);
        ctx.font = '10px Fira Code';
        ctx.fillStyle = '#a7f3d0';
        ctx.fillText('V5 / MT • Теменная кора', -190, 85);

        // Вентральный узел (Ventral: V4 / IT, Нижневисочная кора)
        ctx.beginPath();
        ctx.roundRect(130, 40, 120, 60, 10);
        ctx.fillStyle = '#06090e';
        ctx.fill();
        ctx.fillStyle = 'rgba(244, 63, 94, 0.85)';
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();

        // Порт стыковки на контуре
        ctx.beginPath();
        ctx.arc(190, 40, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#f43f5e';
        ctx.fill();

        ctx.font = '12px Inter';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('ВЕНТРАЛЬНЫЙ («ЧТО?»)', 190, 65);
        ctx.font = '10px Fira Code';
        ctx.fillStyle = '#fecdd3';
        ctx.fillText('V4 • Нижневисочная (IT)', 190, 85);
      }

      hitTestPathwaysNode(pt) {
        if (Math.hypot(pt.x - 0, pt.y - (-25)) < 26) return 'chiasma';
        if (Math.hypot(Math.abs(pt.x) - 90, pt.y - 55) < 30) return 'lgn';
        if (Math.hypot(Math.abs(pt.x) - 30, pt.y - 48) < 20) return 'colliculi';
        if (Math.hypot(Math.abs(pt.x) - 55, pt.y - 200) < 35) return 'v1';
        if (this.subMode === 'streams') {
          if (Math.hypot(pt.x - (-190), pt.y - 70) < 55) return 'dorsal';
          if (Math.hypot(pt.x - 190, pt.y - 70) < 55) return 'ventral';
        }
        return null;
      }

      handlePointerDown(pt, e) {
        if (this.subMode === 'pathways') {
          if (Math.hypot(pt.x - this.stimulusLeft.x, pt.y - this.stimulusLeft.y) < 24) {
            this.isDraggingLeftStim = true;
            return true;
          }
          if (Math.hypot(pt.x - this.stimulusRight.x, pt.y - this.stimulusRight.y) < 24) {
            this.isDraggingRightStim = true;
            return true;
          }

          const node = this.hitTestPathwaysNode(pt);
          if (node) {
            app.openIsolation(node);
            return true;
          }
        } else if (this.subMode === 'streams') {
          const node = this.hitTestPathwaysNode(pt);
          if (node) {
            app.openIsolation(node);
            return true;
          }
        }
        return false;
      }

      handlePointerMove(pt, e) {
        if (this.isDraggingLeftStim) {
          this.stimulusLeftTarget.x = Math.max(-230, Math.min(-20, pt.x));
          this.stimulusLeftTarget.y = Math.max(-230, Math.min(-150, pt.y));
          return true;
        } else if (this.isDraggingRightStim) {
          this.stimulusRightTarget.x = Math.max(20, Math.min(230, pt.x));
          this.stimulusRightTarget.y = Math.max(-230, Math.min(-150, pt.y));
          return true;
        }

        const node = this.hitTestPathwaysNode(pt);
        if (node !== this.hoveredNode) {
          this.hoveredNode = node;
        }
        return false;
      }

      handlePointerUp(pt, e) {
        this.isDraggingLeftStim = false;
        this.isDraggingRightStim = false;
        return false;
      }

      getTheoryContent() {
        return `
          <h3>🧠 Проводящие пути и зрительная кора</h3>
          <p>Зрительный тракт осуществляет пространственную декомпозицию зрительного поля:</p>
          <ul>
            <li><strong>Хиазма:</strong> Частичный полуперекрёст (декуссация). Аксоны от носовых половин сетчатки переходят на противоположную сторону, а от височных идут прямо. В результате всё левое поле зрения проецируется в правое полушарие, а правое поле — в левое.</li>
            <li><strong>Латеральное коленчатое тело (ЛКТ):</strong> Таламическое ядро из 6 слоёв: слои 1–2 (магноцеллюлярные, движение), слои 3–6 (парвоцеллюлярные, цвет и форма).</li>
            <li><strong>Первичная кора V1 (Поле 17):</strong> Нейроны организованы в гиперколонки (колонки ориентационной избирательности Хьюбела-Визела, глазодоминантности и цветные блобы).</li>
            <li><strong>Два корковых потока:</strong> Дорсальный («Где?», теменная доля) анализирует пространственные координаты и движение; Вентральный («Что?», височная доля) отвечает за распознавание объектов и лиц.</li>
          </ul>
        `;
      }
    }
      

    // --- 6. КАМЕРА И МУЛЬТИТАЧ-ДВИЖОК ---
    class CameraEngine {
      constructor(canvas) {
        this.canvas = canvas;
        this.pan = { x: 0, y: 0 };
        this.targetPan = { x: 0, y: 0 };
        this.zoom = 1.0;
        this.targetZoom = 1.0;
        this.minZoom = 0.45;
        this.maxZoom = 4.0;
        
        this.pointers = new Map();
        this.initialPinchDist = 0;
        this.initialZoom = 1.0;
        this.isPanning = false;
        this.lastPointerPos = { x: 0, y: 0 };
        // Инерция «выброса» сцены после отпускания и оценка скорости жеста
        this.flickVel = { x: 0, y: 0 };
        this._moveVel = { x: 0, y: 0 };

        this.initListeners();
      }

      reset() {
        this.targetPan = { x: 0, y: 0 };
        this.targetZoom = 1.0;
        this.flickVel.x = 0;
        this.flickVel.y = 0;
      }

      screenToWorld(screenX, screenY) {
        const rect = this.canvas.getBoundingClientRect();
        const cx = rect.width / 2;
        const cy = rect.height / 2;
        return {
          x: (screenX - rect.left - cx - this.pan.x) / this.zoom,
          y: (screenY - rect.top - cy - this.pan.y) / this.zoom
        };
      }

      // Плавный зум к точке под курсором/щипком: мир «прилипает» к указателю
      zoomAt(screenX, screenY, factor) {
        const rect = this.canvas.getBoundingClientRect();
        const cx = rect.width / 2;
        const cy = rect.height / 2;
        const px = screenX - rect.left - cx;
        const py = screenY - rect.top - cy;
        const newZoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.targetZoom * factor));
        if (newZoom === this.targetZoom) return;
        // Мировая точка под указателем при текущем целевом зуме
        const wx = (px - this.targetPan.x) / this.targetZoom;
        const wy = (py - this.targetPan.y) / this.targetZoom;
        this.targetZoom = newZoom;
        // Держим ту же мировую точку под указателем после зума
        this.targetPan.x = px - wx * newZoom;
        this.targetPan.y = py - wy * newZoom;
      }

      initListeners() {
        this.canvas.addEventListener('pointerdown', (e) => {
          this.canvas.setPointerCapture(e.pointerId);
          this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

          const worldPt = this.screenToWorld(e.clientX, e.clientY);
          const activeMod = app.state.getCurrentModule();
          const consumed = activeMod ? activeMod.handlePointerDown(worldPt, e) : false;

          if (!consumed) {
            // Мгновенный старт перетаскивания: гасим инерцию выброса
            this.flickVel.x = 0;
            this.flickVel.y = 0;
            if (this.pointers.size === 1) {
              this.isPanning = true;
              this.lastPointerPos = { x: e.clientX, y: e.clientY };
              this._moveVel.x = 0;
              this._moveVel.y = 0;
            } else if (this.pointers.size === 2) {
              this.isPanning = false;
              const pts = Array.from(this.pointers.values());
              this.initialPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
              this.initialZoom = this.targetZoom;
            }
          }
        });

        this.canvas.addEventListener('pointermove', (e) => {
          if (this.pointers.has(e.pointerId)) {
            this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          }

          const worldPt = this.screenToWorld(e.clientX, e.clientY);
          const activeMod = app.state.getCurrentModule();
          const consumed = activeMod ? activeMod.handlePointerMove(worldPt, e) : false;

          if (!consumed) {
            if (this.pointers.size === 1 && this.isPanning) {
              const dx = e.clientX - this.lastPointerPos.x;
              const dy = e.clientY - this.lastPointerPos.y;
              this.targetPan.x += dx;
              this.targetPan.y += dy;
              // Оценка скорости жеста — для инерции выброса после отпускания
              this._moveVel.x = this._moveVel.x * 0.6 + (dx * 60) * 0.4;
              this._moveVel.y = this._moveVel.y * 0.6 + (dy * 60) * 0.4;
              this.lastPointerPos = { x: e.clientX, y: e.clientY };
            } else if (this.pointers.size === 2) {
              const pts = Array.from(this.pointers.values());
              const currentDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
              if (this.initialPinchDist > 0) {
                // Инкрементальный щипок вокруг общей точки между пальцами
                const factor = (currentDist / this.initialPinchDist) / (this.targetZoom / this.initialZoom);
                const midX = (pts[0].x + pts[1].x) / 2;
                const midY = (pts[0].y + pts[1].y) / 2;
                this.zoomAt(midX, midY, factor);
                this.initialPinchDist = currentDist;
                this.initialZoom = this.targetZoom;
              }
            }
          }
        });

        const handlePointerEnd = (e) => {
          this.pointers.delete(e.pointerId);
          try { this.canvas.releasePointerCapture(e.pointerId); } catch(err) {}

          const worldPt = this.screenToWorld(e.clientX, e.clientY);
          const activeMod = app.state.getCurrentModule();
          if (activeMod) activeMod.handlePointerUp(worldPt, e);

          if (this.pointers.size === 0) {
            if (this.isPanning) {
              // Инерция выброса: сцена продолжает скользить и плавно гаснет
              this.flickVel.x = this._moveVel.x;
              this.flickVel.y = this._moveVel.y;
            }
            this.isPanning = false;
          } else if (this.pointers.size === 1) {
            this.isPanning = true;
            const remaining = Array.from(this.pointers.values())[0];
            this.lastPointerPos = { x: remaining.x, y: remaining.y };
            this._moveVel.x = 0;
            this._moveVel.y = 0;
          }
        };

        this.canvas.addEventListener('pointerup', handlePointerEnd);
        this.canvas.addEventListener('pointercancel', handlePointerEnd);

        this.canvas.addEventListener('wheel', (e) => {
          e.preventDefault();
          const zoomDelta = -e.deltaY * 0.0015;
          this.zoomAt(e.clientX, e.clientY, 1 + zoomDelta);
        }, { passive: false });
      }

      update(dt) {
        // Инерция выброса сцены (экспоненциальное затухание скорости)
        if (!this.isPanning && (Math.abs(this.flickVel.x) > 0.5 || Math.abs(this.flickVel.y) > 0.5)) {
          this.targetPan.x += this.flickVel.x * dt;
          this.targetPan.y += this.flickVel.y * dt;
          const decay = Math.exp(-3.6 * dt);
          this.flickVel.x *= decay;
          this.flickVel.y *= decay;
          if (Math.abs(this.flickVel.x) < 0.5) this.flickVel.x = 0;
          if (Math.abs(this.flickVel.y) < 0.5) this.flickVel.y = 0;
        }

        // Маслянистое сглаживание: current += (target - current) * (1 - exp(-speed * dt))
        // Во время перетаскивания — высокая скорость (мгновенный отклик без задержки)
        const panSpeed = this.isPanning ? 26 : 12;
        this.pan.x = damp(this.pan.x, this.targetPan.x, panSpeed, dt);
        this.pan.y = damp(this.pan.y, this.targetPan.y, panSpeed, dt);
        this.zoom = damp(this.zoom, this.targetZoom, 14, dt);
      }

      apply(ctx, width, height) {
        ctx.translate(width / 2 + this.pan.x, height / 2 + this.pan.y);
        ctx.scale(this.zoom, this.zoom);
      }
    }

    // --- 7. СИСТЕМА ОНБОРДИНГА ---
    class OnboardingManager {
      constructor() {
        this.steps = [
          {
            title: 'Интерактивная Анатомия Глаза',
            text: 'Перед вами интерактивная модель глаза: роговица, хрусталик, сетчатка и зрительный нерв. Сцену можно перемещать мышью или пальцем, приближать колесиком и кликать по структурам для вызова физиологических карточек.',
            targetId: null
          },
          {
            title: 'Модуль 1: Оптика & Аккомодация',
            text: 'Переключитесь на Модуль 1 для исследования трассировки лучей Снеллиуса, перемещения горящей свечи и управления ресничной мышцей.',
            targetId: 'tour-step-tabs'
          },
          {
            title: 'Телеметрия в Реальном Времени',
            text: 'Отслеживайте диоптрии, диаметр зрачка, потенциал палочек и спайковую активность зрительного нерва со спарклайнами.',
            targetId: 'tour-step-panel'
          },
          {
            title: 'Зрачковый Рефлекс и Свет',
            text: 'Регулируйте ползунок освещенности (Люкс) в панели телеметрии — гладкие мышцы радужки плавно сузят или расширят зрачок!',
            targetId: null
          }
        ];

        this.currentStep = 0;
        this.isActive = false;

        this.backdrop = document.getElementById('onboarding-backdrop');
        this.box = document.getElementById('onboarding-box');
        this.highlight = document.getElementById('tour-highlight-ring');
        this.titleEl = document.getElementById('tour-title');
        this.textEl = document.getElementById('tour-text');
        this.counterEl = document.getElementById('tour-counter');
        this.btnNext = document.getElementById('tour-btn-next');
        this.btnSkip = document.getElementById('tour-btn-skip');
        this.btnClose = document.getElementById('tour-close-btn');

        this.initEvents();
      }

      initEvents() {
        this.btnNext.addEventListener('click', () => this.next());
        this.btnSkip.addEventListener('click', () => this.finish());
        this.btnClose.addEventListener('click', () => this.finish());
        // Держим подсказку в границах viewport при ресайзе и повороте экрана
        const reposition = () => { if (this.isActive) this.showStep(); };
        window.addEventListener('resize', reposition);
        if (window.visualViewport) {
          window.visualViewport.addEventListener('resize', reposition);
        }
      }

      checkAutoStart() {
        const completed = localStorage.getItem('biovision_onboarding_completed');
        if (!completed) {
          setTimeout(() => this.start(), 700);
        }
      }

      start() {
        this.currentStep = 0;
        this.isActive = true;
        this.backdrop.classList.add('active');
        this.box.style.display = 'flex';
        if (typeof app !== 'undefined' && app && app.pauseScene) app.pauseScene();
        this.showStep();
      }

      showStep() {
        const step = this.steps[this.currentStep];
        this.titleEl.textContent = step.title;
        this.textEl.textContent = step.text;
        this.counterEl.textContent = `Шаг ${this.currentStep + 1} из ${this.steps.length}`;
        this.btnNext.textContent = this.currentStep === this.steps.length - 1 ? 'Начать работу! ✓' : 'Далее ➔';

        const M = 12;
        const header = document.querySelector('.top-header');
        const headerH = header ? Math.ceil(header.getBoundingClientRect().bottom) : 64;
        const minTop = headerH + M;

        this.box.style.maxHeight = Math.max(140, window.innerHeight - minTop - M) + 'px';
        this.box.style.overflowY = 'auto';

        if (step.targetId) {
          const el = document.getElementById(step.targetId);
          if (el) {
            const rect = el.getBoundingClientRect();
            this.highlight.style.display = 'block';
            this.box.style.transform = 'none';
            this.highlight.style.top = (rect.top - 4) + 'px';
            this.highlight.style.left = (rect.left - 4) + 'px';
            this.highlight.style.width = (rect.width + 8) + 'px';
            this.highlight.style.height = (rect.height + 8) + 'px';

            // Позиционируем по реальным размерам подсказки и clamp в viewport,
            // не допуская наложения на верхнюю панель.
            const bw = this.box.offsetWidth || 340;
            const bh = this.box.offsetHeight || 220;
            let top = rect.bottom + 16;
            if (top + bh + M > window.innerHeight) {
              top = rect.top - bh - 16;
            }
            top = Math.max(minTop, Math.min(top, window.innerHeight - bh - M));
            let left = rect.left + rect.width / 2 - bw / 2;
            left = Math.max(M, Math.min(left, window.innerWidth - bw - M));
            this.box.style.top = top + 'px';
            this.box.style.left = left + 'px';
            return;
          }
        }

        this.highlight.style.display = 'none';
        this.box.style.transform = 'none';
        const bw = this.box.offsetWidth || 340;
        const bh = this.box.offsetHeight || 220;
        const top = Math.max(minTop, Math.round((window.innerHeight - bh) / 2));
        const left = Math.max(M, Math.round((window.innerWidth - bw) / 2));
        this.box.style.top = Math.min(top, window.innerHeight - bh - M) + 'px';
        this.box.style.left = Math.min(left, window.innerWidth - bw - M) + 'px';
      }

      next() {
        if (this.currentStep < this.steps.length - 1) {
          this.currentStep++;
          this.showStep();
        } else {
          this.finish();
        }
      }

      finish() {
        this.isActive = false;
        this.backdrop.classList.remove('active');
        this.box.style.display = 'none';
        this.highlight.style.display = 'none';
        localStorage.setItem('biovision_onboarding_completed', 'true');
        if (typeof app !== 'undefined' && app && app.syncScenePause) app.syncScenePause();
      }
    }

    // --- 7b. 3D-ИНСПЕКТОР ОРГАНА (THREE.JS • ORBIT + CROSS-SECTION) ---
    const BioTextures = (() => {
      const SIZE = 256;
      const cache = new Map();

      // Детерминированный ГПСЧ
      function rng(seed) {
        let s = (seed * 9301 + 49297) % 233280;
        return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
      }

      // Таблица градиентов для гладкого value-noise
      function makeNoise(seed) {
        const r = rng(seed || 1);
        const perm = new Uint8Array(512);
        const grad = new Float32Array(256);
        for (let i = 0; i < 256; i++) { perm[i] = i; grad[i] = r() * 2 - 1; }
        for (let i = 255; i > 0; i--) {
          const j = Math.floor(r() * (i + 1));
          const t = perm[i]; perm[i] = perm[j]; perm[j] = t;
        }
        for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
        const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
        const lerp = (a, b, t) => a + (b - a) * t;
        // 2D value-noise с периодом period (бесшовная тайловая текстура)
        return function noise2(x, y, period) {
          const P = period || 256;
          const xi = Math.floor(x), yi = Math.floor(y);
          const xf = x - xi, yf = y - yi;
          const x0 = ((xi % P) + P) % P, y0 = ((yi % P) + P) % P;
          const x1 = (x0 + 1) % P, y1 = (y0 + 1) % P;
          const v00 = grad[perm[(perm[x0 & 255] + y0) & 255]];
          const v10 = grad[perm[(perm[x1 & 255] + y0) & 255]];
          const v01 = grad[perm[(perm[x0 & 255] + y1) & 255]];
          const v11 = grad[perm[(perm[x1 & 255] + y1) & 255]];
          const u = fade(xf), v = fade(yf);
          return lerp(lerp(v00, v10, u), lerp(v01, v11, u), v);
        };
      }

      // fBm: 4–5 октав
      function fbm(noise, x, y, basePeriod, octaves) {
        let amp = 0.5, freq = 1, sum = 0, norm = 0;
        const oct = octaves || 4;
        for (let o = 0; o < oct; o++) {
          sum += amp * noise(x * freq, y * freq, basePeriod * freq);
          norm += amp;
          amp *= 0.5;
          freq *= 2;
        }
        return sum / Math.max(0.0001, norm);
      }

      // Ячеистый шум Вороного (F1): точки решётки со случайным смещением
      function voronoi(x, y, cells, seed) {
        const r = rng((seed || 7) * 31 + 3);
        const pts = [];
        for (let i = 0; i < cells * cells; i++) pts.push({ x: r(), y: r(), f: r() });
        const cx = Math.floor(x * cells), cy = Math.floor(y * cells);
        let f1 = 9, f1f = 0.5;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const gx = ((cx + dx) % cells + cells) % cells;
            const gy = ((cy + dy) % cells + cells) % cells;
            const p = pts[gy * cells + gx];
            const px = (cx + dx + p.x) / cells;
            const py = (cy + dy + p.y) / cells;
            const d = Math.hypot(x - px, y - py);
            if (d < f1) { f1 = d; f1f = p.f; }
          }
        }
        return { d: f1, f: f1f };
      }

      // --- Карта высот: кора (извилины-«черви» + глубокие борозды) ---
      function cortexHeight(size) {
        const noise = makeNoise(1337);
        const h = new Float32Array(size * size);
        const warpN = makeNoise(4242);
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const u = x / size, v = y / size;
            // Доменное искажение — извилины становятся изогнутыми «червями»
            const wx = u + 0.16 * fbm(warpN, u * 3, v * 3, 3, 4);
            const wy = v + 0.16 * fbm(warpN, u * 3 + 11.3, v * 3 + 7.7, 3, 4);
            const band = Math.sin((wx * 5.4 + wy * 2.1) * Math.PI * 2 + fbm(noise, u * 2, v * 2, 2, 3) * 2.4);
            // 1 — гребень извилины, 0 — дно борозды (резкий, глубокий профиль)
            let ridge = Math.pow(1 - Math.abs(band), 2.15);
            // Вторичная сеть мелких бороздок
            const band2 = Math.sin((wx * 3.1 - wy * 6.2) * Math.PI * 2 + 1.7);
            ridge *= 0.86 + 0.14 * Math.pow(1 - Math.abs(band2), 3);
            // Микрорельеф клеточной зернистости
            const grain = fbm(noise, u * 46, v * 46, 46, 3);
            let value = ridge * 0.82 + 0.16 * (grain * 0.5 + 0.5);
            // Глубокие расщелины-борозды «вырезаем» вниз
            const sulcus = smoothstep(0.18, 0.02, Math.abs(band));
            value -= sulcus * 0.36;
            h[y * size + x] = Math.max(0, Math.min(1, value));
          }
        }
        return h;
      }

      function smoothstep(edge0, edge1, x) {
        const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0 || 1e-6)));
        return t * t * (3 - 2 * t);
      }

      // --- Карта высот: мозжечок (folia cerebelli — плотные волнистые листки) ---
      function foliaHeight(size) {
        const noise = makeNoise(9001);
        const warpN = makeNoise(3121);
        const h = new Float32Array(size * size);
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const u = x / size, v = y / size;
            const wob = 0.035 * Math.sin(u * Math.PI * 2 * 2.0) + 0.022 * fbm(warpN, u * 4, v * 2, 4, 3);
            const band = Math.sin((v + wob) * Math.PI * 2 * 22);
            let ridge = Math.pow(1 - Math.abs(band), 3.0);
            ridge *= 0.9 + 0.1 * (fbm(noise, u * 40, v * 60, 40, 2) * 0.5 + 0.5);
            // Продольные бороздки между листками
            const sulcus = smoothstep(0.14, 0.0, Math.abs(band));
            h[y * size + x] = Math.max(0, Math.min(1, ridge - sulcus * 0.4));
          }
        }
        return h;
      }

      // --- Карта высот: волокнистая ткань (пучки аксонов / трабекулы / ламеллы) ---
      function fiberHeight(size, kind) {
        const noise = makeNoise(555);
        const h = new Float32Array(size * size);
        const cx = size / 2, cy = size / 2;
        // Ячеистая сетка Вороного — точки строятся ОДИН раз (а не на каждый пиксель)
        const vCells = 18;
        const vRnd = rng(11 * 31 + 3);
        const vPts = [];
        for (let i = 0; i < vCells * vCells; i++) vPts.push({ x: vRnd(), y: vRnd() });
        const cellDist = (x, y) => {
          const gx0 = Math.floor(x * vCells), gy0 = Math.floor(y * vCells);
          let f1 = 9;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const gx = ((gx0 + dx) % vCells + vCells) % vCells;
              const gy = ((gy0 + dy) % vCells + vCells) % vCells;
              const p = vPts[gy * vCells + gx];
              const d = Math.hypot(x - (gx0 + dx + p.x) / vCells, y - (gy0 + dy + p.y) / vCells);
              if (d < f1) f1 = d;
            }
          }
          return f1;
        };
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const u = x / size, v = y / size;
            const dx = (x - cx) / cx, dy = (y - cy) / cy;
            const r = Math.hypot(dx, dy);
            const a = Math.atan2(dy, dx);
            let value;
            if (kind === 'radial') {
              const wob = 0.06 * fbm(noise, u * 8, v * 8, 8, 3);
              value = Math.pow(Math.abs(Math.sin((a / (Math.PI * 2) + wob) * Math.PI * 2 * 54)), 1.7);
              value *= 0.75 + 0.25 * Math.cos(r * 9.0);
            } else if (kind === 'rings') {
              const wob = 0.03 * fbm(noise, u * 5, v * 5, 5, 3);
              value = Math.pow(Math.abs(Math.sin((r + wob) * Math.PI * 2 * 17)), 2.0);
            } else {
              // Продольные фасцикулы
              const wob = 0.05 * fbm(noise, u * 6, v * 3, 6, 3);
              value = Math.pow(Math.abs(Math.sin((u * 4 + wob) * Math.PI * 2 * 13)), 1.8);
              value *= 0.8 + 0.2 * Math.cos(v * 22.0);
            }
            // Трабекулярная ячеистость
            value = value * 0.78 + smoothstep(0.05, 0.0, cellDist(u, v)) * 0.22;
            h[y * size + x] = Math.max(0, Math.min(1, value));
          }
        }
        return h;
      }

      // Карта высот → RGB-карта нормалей (оператор Собеля)
      function normalFromHeight(h, size, strength) {
        const cv = document.createElement('canvas');
        cv.width = cv.height = size;
        const ctx = cv.getContext('2d');
        const img = ctx.createImageData(size, size);
        const s = strength || 2.4;
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const xm = (x - 1 + size) % size, xp = (x + 1) % size;
            const ym = (y - 1 + size) % size, yp = (y + 1) % size;
            // Собель 3×3
            const tl = h[ym * size + xm], t = h[ym * size + x], tr = h[ym * size + xp];
            const l = h[y * size + xm], r = h[y * size + xp];
            const bl = h[yp * size + xm], b = h[yp * size + x], br = h[yp * size + xp];
            const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
            const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
            // Вектор нормали (-dx, -dy, 1), нормированный
            let nx = -dx * s, ny = -dy * s, nz = 1;
            const len = Math.hypot(nx, ny, nz) || 1;
            nx /= len; ny /= len; nz /= len;
            const i = (y * size + x) * 4;
            img.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
            img.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
            img.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
            img.data[i + 3] = 255;
          }
        }
        ctx.putImageData(img, 0, 0);
        const tex = new THREE.CanvasTexture(cv);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = 4;
        return tex;
      }

      // Карта высот → карта шероховатости (гребни блестят, расщелины матовые)
      function roughnessFromHeight(h, size, shiny, matte) {
        const cv = document.createElement('canvas');
        cv.width = cv.height = size;
        const ctx = cv.getContext('2d');
        const img = ctx.createImageData(size, size);
        const lo = shiny === undefined ? 0.25 : shiny;
        const hi = matte === undefined ? 0.88 : matte;
        for (let i = 0; i < size * size; i++) {
          const v = Math.round((hi + (lo - hi) * h[i]) * 255);
          img.data[i * 4] = v;
          img.data[i * 4 + 1] = v;
          img.data[i * 4 + 2] = v;
          img.data[i * 4 + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
        const tex = new THREE.CanvasTexture(cv);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = 4;
        return tex;
      }

      // Лёгкая карта альбедо из высот (затемняет борозды, не перекрашивая ткань)
      function albedoFromHeight(h, size, tint) {
        const cv = document.createElement('canvas');
        cv.width = cv.height = size;
        const ctx = cv.getContext('2d');
        const img = ctx.createImageData(size, size);
        const c = new THREE.Color(tint === undefined ? 0xffffff : tint);
        for (let i = 0; i < size * size; i++) {
          const v = h[i];
          const k = 0.55 + 0.45 * v; // дно борозды темнее
          img.data[i * 4] = Math.round(c.r * 255 * k);
          img.data[i * 4 + 1] = Math.round(c.g * 255 * k);
          img.data[i * 4 + 2] = Math.round(c.b * 255 * k);
          img.data[i * 4 + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
        const tex = new THREE.CanvasTexture(cv);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = 4;
        return tex;
      }

      // Карта затенения полостей (AO): дно борозд темнее, гребни светлее.
      // Используется вместе с normalMap, чтобы рельеф не выглядел «пластиком».
      function aoFromHeight(h, size) {
        const cv = document.createElement('canvas');
        cv.width = cv.height = size;
        const ctx = cv.getContext('2d');
        const img = ctx.createImageData(size, size);
        for (let i = 0; i < size * size; i++) {
          const v = Math.max(0, Math.min(1, h[i]));
          const ao = Math.round(255 * (0.45 + 0.55 * Math.pow(v, 0.65)));
          img.data[i * 4] = ao;
          img.data[i * 4 + 1] = ao;
          img.data[i * 4 + 2] = ao;
          img.data[i * 4 + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
        const tex = new THREE.CanvasTexture(cv);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = 4;
        return tex;
      }

      function build(kind) {
        const size = SIZE;
        let h, normalScale, shiny, matte, tint;
        if (kind === 'cortex') {
          h = cortexHeight(size);
          normalScale = 0.85; shiny = 0.25; matte = 0.88; tint = 0xd9c4b8;
        } else if (kind === 'folia') {
          h = foliaHeight(size);
          normalScale = 1.1; shiny = 0.3; matte = 0.9; tint = 0xcbb6d8;
        } else {
          h = fiberHeight(size, kind === 'fibrousRings' ? 'rings' : kind === 'fibrousRadial' ? 'radial' : 'long');
          normalScale = 1.2; shiny = 0.32; matte = 0.82; tint = 0xf0e6d2;
        }
        return {
          normalMap: normalFromHeight(h, size, normalScale),
          roughnessMap: roughnessFromHeight(h, size, shiny, matte),
          albedoMap: albedoFromHeight(h, size, tint),
          aoMap: aoFromHeight(h, size),
          normalScale: new THREE.Vector2(normalScale, normalScale),
          size
        };
      }

      const api = {
        cortex() { if (!cache.has('cortex')) cache.set('cortex', build('cortex')); return cache.get('cortex'); },
        cerebellum() { if (!cache.has('folia')) cache.set('folia', build('folia')); return cache.get('folia'); },
        fibrous(kind) {
          const k = kind === 'rings' ? 'fibrousRings' : kind === 'radial' ? 'fibrousRadial' : 'fibrousLong';
          if (!cache.has(k)) cache.set(k, build(k));
          return cache.get(k);
        },
        // Увеличенная детализация извилин для 3D-коры: те же карты, но с повтором UV
        cortexDetail() {
          if (!cache.has('cortexDetail')) {
            const base = api.cortex();
            const tiled = (tex, repeat) => {
              const c = tex.clone();
              c.needsUpdate = true;
              c.wrapS = c.wrapT = THREE.RepeatWrapping;
              c.repeat.set(repeat, repeat);
              return c;
            };
            cache.set('cortexDetail', {
              normalMap: tiled(base.normalMap, 1.7),
              roughnessMap: tiled(base.roughnessMap, 1.7),
              albedoMap: tiled(base.albedoMap, 1.7),
              aoMap: tiled(base.aoMap, 1.7),
              normalScale: base.normalScale.clone().multiplyScalar(1.2),
              size: base.size
            });
          }
          return cache.get('cortexDetail');
        },
        // Совместимость с ТЗ: createBrainCortexTextures / createCerebellumFoliaTextures / createFibrousTissueTextures
        createBrainCortexTextures() { return api.cortex(); },
        createCerebellumFoliaTextures() { return api.cerebellum(); },
        createFibrousTissueTextures(kind) { return api.fibrous(kind); }
      };
      return api;
    })();

    // ---------- Общие 3D-хелперы: свечение, шумовые нормали, rim-light ----------
    const _tex3dCache = { glow: null, noise: null };

    // Мягкая круговая текстура свечения (для светящихся частиц импульсов)
    function glowTexture() {
      if (_tex3dCache.glow) return _tex3dCache.glow;
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.35, 'rgba(255,255,255,0.55)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
      _tex3dCache.glow = new THREE.CanvasTexture(c);
      return _tex3dCache.glow;
    }

    // Мягкий шум для bump-нормалей (микрорельеф извилин и тканей)
    function noiseTexture() {
      if (_tex3dCache.noise) return _tex3dCache.noise;
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d');
      let s = 424242;
      const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
      g.fillStyle = '#808080';
      g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 900; i++) {
        const x = rnd() * 128, y = rnd() * 128, r = 2 + rnd() * 14;
        const v = rnd() > 0.5 ? 255 : 0;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(${v},${v},${v},0.16)`);
        gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = gr;
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      _tex3dCache.noise = tex;
      return tex;
    }

    // Приглушение цвета: глубокие натуральные тёмные тона тканей
    // (убирает «кислотные» оттенки и «масляный» глянец материалов 3D-моделей)
    function muteHex(hex, maxSat, lMin, lMax) {
      const c = new THREE.Color(hex);
      const hsl = {};
      c.getHSL(hsl);
      c.setHSL(hsl.h, Math.min(hsl.s, maxSat !== undefined ? maxSat : 0.30) * 0.8,
        Math.max(lMin !== undefined ? lMin : 0.13, Math.min(lMax !== undefined ? lMax : 0.40, hsl.l * 0.55)));
      return c.getHex();
    }

    // Мягкий rim-light (подповерхностный отблеск по краям) — инъекция в шейдер
    function applyRim(mat, color = 0x66d9ff, power = 3.2, strength = 0.22) {
      if (!mat || mat.__rimApplied) return mat;
      mat.__rimApplied = true;
      const prev = mat.onBeforeCompile;
      mat.onBeforeCompile = (shader, renderer) => {
        if (prev) prev(shader, renderer);
        shader.uniforms.uRimColor = { value: new THREE.Color(color) };
        shader.uniforms.uRimPower = { value: power };
        shader.uniforms.uRimStrength = { value: strength };
        // ВАЖНО: uniforms обязаны быть объявлены в самом шейдере, иначе
        // компиляция падает ('uRimPower' : undeclared identifier) и program
        // становится невалидным — тогда НИ ОДИН меш не отрисовывается.
        shader.fragmentShader =
          'uniform vec3 uRimColor;\nuniform float uRimPower;\nuniform float uRimStrength;\n' +
          shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            vec3 vDir = normalize(vViewPosition);
            float rim = pow(1.0 - clamp(dot(normalize(normal), vDir), 0.0, 1.0), uRimPower);
            totalEmissiveRadiance += uRimColor * rim * uRimStrength;
          }`
        );
      };
      mat.needsUpdate = true;
      return mat;
    }

    // ---------- Пул светящихся импульсов со шлейфом (пуллинг объектов, 1 draw call) ----------
    class ImpulsePool {
      constructor(parent, opts = {}) {
        if (typeof THREE === 'undefined') return;
        this.parent = parent;
        this.max = opts.max || 24;
        this.trailLen = opts.trailLen || 10;
        this.slots = [];
        for (let i = 0; i < this.max; i++) {
          this.slots.push({
            active: false, curve: null, t: 0, speed: 0.42,
            color: new THREE.Color(0x00f0ff), trail: true
          });
        }
        // Один буфер на все импульсы: голова + шлейф — без пересоздания объектов
        const n = this.max * this.trailLen;
        this.positions = new Float32Array(n * 3);
        this.colors = new Float32Array(n * 3);
        // Неактивные частицы паркуются в (0,0,0) с нулевым цветом (аддитивный
        // блендинг делает их невидимыми) и НЕ портят границы моделей
        for (let i = 0; i < n; i++) {
          this.positions[i * 3] = 0; this.positions[i * 3 + 1] = 0; this.positions[i * 3 + 2] = 0;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
        this.points = new THREE.Points(geo, new THREE.PointsMaterial({
          size: opts.size || 0.32,
          map: glowTexture(),
          vertexColors: true,
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          sizeAttenuation: true
        }));
        this.points.frustumCulled = false;
        this.points.renderOrder = 12;
        if (parent) parent.add(this.points);
      }

      spawn(curve, opts = {}) {
        if (!curve || !this.slots) return;
        // Свободный слот или самый старый — объекты только переиспользуются
        let slot = null;
        for (const s of this.slots) if (!s.active) { slot = s; break; }
        if (!slot) {
          slot = this.slots[0];
          for (const s of this.slots) if (s.t > slot.t) slot = s;
        }
        slot.active = true;
        slot.curve = curve;
        slot.t = 0;
        slot.speed = opts.speed || 0.42;
        slot.trail = opts.trail !== false;
        slot.color.set(opts.color !== undefined ? opts.color : 0x00f0ff);
      }

      update(dt) {
        if (!this.slots || !this.points) return;
        const pos = this.positions, col = this.colors;
        const p = this._p || (this._p = new THREE.Vector3());
        for (let s = 0; s < this.slots.length; s++) {
          const slot = this.slots[s];
          const base = s * this.trailLen;
          if (!slot.active) {
            for (let k = 0; k < this.trailLen; k++) {
              const i = (base + k) * 3;
              pos[i] = pos[i + 1] = pos[i + 2] = 0;
              col[i] = col[i + 1] = col[i + 2] = 0;
            }
            continue;
          }
          slot.t += dt * slot.speed;
          if (slot.t >= 1.06) { slot.active = false; continue; }
          const fade = slot.t > 0.82 ? Math.max(0, (1 - slot.t) / 0.24) : 1;
          const headT = Math.min(0.999, slot.t);
          for (let k = 0; k < this.trailLen; k++) {
            const back = slot.trail ? k * 0.026 : 0;
            const pt = slot.curve.getPointAt(Math.max(0, headT - back), p);
            const i = (base + k) * 3;
            pos[i] = pt.x; pos[i + 1] = pt.y; pos[i + 2] = pt.z;
            const fall = 1 - k / this.trailLen;
            const b = fade * fall * fall;
            col[i] = slot.color.r * b;
            col[i + 1] = slot.color.g * b;
            col[i + 2] = slot.color.b * b;
          }
        }
        this.points.geometry.attributes.position.needsUpdate = true;
        this.points.geometry.attributes.color.needsUpdate = true;
      }

      dispose() {
        if (!this.points) return;
        if (this.parent) this.parent.remove(this.points);
        this.points.geometry.dispose();
        this.points.material.dispose();
        this.points = null;
        this.slots = [];
      }
    }

    // ---------- ЭТАЛОННОЕ 3D-УПРАВЛЕНИЕ 1:1 (Mouse & Touch) ----------
    // Чистая сферическая орбитальная камера вокруг (0,0,0):
    //  - ЛКМ / 1 палец — вращение строго по руке (без конвульсий);
    //  - ПКМ / Shift+ЛКМ / два пальца — перемещение детали (modelGroup.position);
    //  - Колесо / щипок — зум в строгих границах 4.2 … 18.0;
    //  - после отпускания — только мягкое затухание последнего импульса (0.88).
    class OrbitControls1to1 {
      constructor(dom, modelGroup, opts = {}) {
        this.dom = dom;
        this.modelGroup = modelGroup;
        this.minRadius = opts.minRadius !== undefined ? opts.minRadius : 4.6;
        this.maxRadius = opts.maxRadius !== undefined ? opts.maxRadius : 18.0;
        this.targetTheta = opts.theta !== undefined ? opts.theta : 0.62;
        this.targetPhi = opts.phi !== undefined ? opts.phi : 1.12;
        this.theta = this.targetTheta;
        this.phi = this.targetPhi;
        this.targetRadius = opts.radius !== undefined ? opts.radius : 7.5;
        this.radius = this.targetRadius;
        this._homeRadius = this.targetRadius;
        this._homeTheta = this.targetTheta;
        this._homePhi = this.targetPhi;
        this.velTheta = 0;
        this.velPhi = 0;
        this.isDragging = false;
        this.panMode = false;
        this.autoSpin = opts.autoSpin !== undefined ? opts.autoSpin : false;
        this.fov = opts.fov !== undefined ? opts.fov : 42;
        this.owner = opts.owner || null;
        this.target = opts.target ? opts.target.clone() : new THREE.Vector3();
        this._pointers = new Map();
        this._pinch = 0;
        this._lastMid = null;
        // Дополнительный запас панорамы в мировых единицах: при разборке
        // нужно уметь наехать на крайний слой, не упираясь в центр кадра.
        this.panLimit = 0;
        // Строгая орбита: в 3D-мозге панорама полностью отключена
        this.panEnabled = opts.panEnabled !== false;
        // Зум колесом не должен сдвигать деталь: камера всегда смотрит в (0,0,0)
        this.zoomPan = opts.zoomPan !== false;
        this._moved = 0;
        this._last = { x: 0, y: 0 };
        this._bind();
      }

      clampPhi(v) { return Math.max(0.22, Math.min(Math.PI - 0.22, v)); }
      clampRadius(v) { return Math.max(this.minRadius, Math.min(this.maxRadius, v)); }
      moved() { return this._moved; }

      // 1 пиксель курсора = 1:1 смещению детали в мировых единицах
      unitsPerPixel() {
        const h = (this.dom && this.dom.clientHeight) || 600;
        return 2 * this.radius * Math.tan((this.fov * Math.PI / 180) / 2) / h;
      }

      panBy(dxPx, dyPx) {
        if (!this.panEnabled) return;
        const g = this.modelGroup;
        if (!g) return;
        const k = this.unitsPerPixel();
        g.position.x += dxPx * k;
        g.position.y -= dyPx * k;
        this.clampGroup();
      }

      // Деталь остаётся в пределах экрана
      clampGroup(r) {
        const g = this.modelGroup;
        if (!g) return;
        const R = r || Math.min(this.radius, this.targetRadius) || this.radius;
        const half = R * Math.tan((this.fov * Math.PI / 180) / 2);
        const aspect = (this.dom && this.dom.clientWidth && this.dom.clientHeight)
          ? this.dom.clientWidth / this.dom.clientHeight : 1.7;
        const limX = Math.max(half * aspect, this.panLimit || 0);
        const limY = Math.max(half, (this.panLimit || 0) * 0.6);
        g.position.x = Math.max(-limX, Math.min(limX, g.position.x));
        g.position.y = Math.max(-limY, Math.min(limY, g.position.y));
      }

      // Зум колесом: только радиус камеры. В студийных окнах (zoomPan: false)
      // панорама не трогается вообще — деталь всегда остаётся в центре кадра.
      zoomAtCursor(screenX, screenY, factor) {
        const oldR = this.targetRadius;
        const newR = this.clampRadius(oldR * factor);
        if (Math.abs(newR - oldR) < 1e-6) return;
        const W = (this.dom && this.dom.clientWidth) || 1200;
        const H = (this.dom && this.dom.clientHeight) || 800;
        const ndcX = Math.max(-1, Math.min(1, (screenX / W) * 2 - 1));
        const ndcY = Math.max(-1, Math.min(1, -((screenY / H) * 2 - 1)));
        const halfH = (oldR - newR) * Math.tan((this.fov * Math.PI / 180) / 2);
        const g = this.zoomPan ? this.modelGroup : null;
        // Реальный aspect камеры (канвас может не совпадать с CSS-размером по высоте)
        const camAspect = (this._camera && this._camera.aspect) ? this._camera.aspect : (W / H);
        const halfW = halfH * camAspect;
        if (g) {
          // Смещение считаем в ЭКРАННЫХ осях камеры, а не в мировых X/Y:
          // при повёрнутой камере мировые оси смотрят в другую сторону экрана,
          // и зум уезжал в противоположную половину детали.
          const cam = this._camera;
          if (cam && cam.matrixWorld) {
            const right = this._rightV || (this._rightV = new THREE.Vector3());
            const up = this._upV || (this._upV = new THREE.Vector3());
            right.setFromMatrixColumn(cam.matrixWorld, 0).normalize();
            up.setFromMatrixColumn(cam.matrixWorld, 1).normalize();
            // Точка под курсором остаётся на месте: модель едет против курсора
            g.position.addScaledVector(right, -ndcX * halfW);
            g.position.addScaledVector(up, -ndcY * halfH);
          } else {
            g.position.x -= ndcX * halfW;
            g.position.y -= ndcY * halfH;
          }
        }
        this.targetRadius = newR;
        this.clampGroup(newR);
      }

      reset() {
        this.targetTheta = this._homeTheta !== undefined ? this._homeTheta : 0.62;
        this.targetPhi = this._homePhi !== undefined ? this._homePhi : 1.12;
        this.theta = this.targetTheta;
        this.phi = this.targetPhi;
        this.targetRadius = this._homeRadius !== undefined ? this._homeRadius : 7.5;
        this.radius = this.targetRadius;
        this.velTheta = 0;
        this.velPhi = 0;
        if (this.modelGroup) this.modelGroup.position.set(0, 0, 0);
      }

      update(dt) {
        dt = Math.min(dt || 1 / 60, 0.1);
        if (!this.isDragging) {
          // Мягкое затухание последнего импульса: vel *= 0.88 за кадр (60 fps)
          const decay = Math.pow(0.88, Math.max(dt, 1e-4) * 60);
          if (Math.abs(this.velTheta) > 1e-5 || Math.abs(this.velPhi) > 1e-5) {
            this.targetTheta += this.velTheta;
            this.targetPhi = this.clampPhi(this.targetPhi + this.velPhi);
            this.velTheta *= decay;
            this.velPhi *= decay;
          } else if (this.autoSpin) {
            this.targetTheta += dt * 0.1; // автовращение (стоп при касании)
          }
        }
        // Текущие углы плавно догоняют целевые: 0.22 за кадр при 60 fps
        const dtK = Math.max(dt, 1e-4) * 60;
        const k = 1 - Math.pow(1 - 0.22, dtK);
        this.theta += (this.targetTheta - this.theta) * k;
        this.phi += (this.targetPhi - this.phi) * k;
        this.targetRadius = this.clampRadius(this.targetRadius);
        this.radius += (this.targetRadius - this.radius) * (1 - Math.pow(1 - 0.18, dtK));
      }

      apply(camera) {
        if (!camera) return;
        this._camera = camera;
        const r = this.radius;
        const t = this.target;
        camera.position.set(
          t.x + r * Math.sin(this.phi) * Math.cos(this.theta),
          t.y + r * Math.cos(this.phi),
          t.z + r * Math.sin(this.phi) * Math.sin(this.theta)
        );
        camera.lookAt(t.x, t.y, t.z);
      }

      _bind() {
        const c = this.dom;
        if (!c) return;
        this._bound = [];
        const on = (type, fn, opts) => { c.addEventListener(type, fn, opts); this._bound.push([type, fn, opts]); };
        const pos = (e) => {
          const r = c.getBoundingClientRect();
          return { x: e.clientX - r.left, y: e.clientY - r.top };
        };
        on('contextmenu', e => e.preventDefault());
        on('pointerdown', (e) => {
          try { c.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
          this._pointers.set(e.pointerId, pos(e));
          this._last = pos(e);
          this._moved = 0;
          if (this._pointers.size === 2) {
            const [a, b] = [...this._pointers.values()];
            this._pinch = Math.hypot(a.x - b.x, a.y - b.y);
            this._lastMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            this.panMode = true;
            this.isDragging = false;
            return;
          }
          // ЛКМ / 1 палец — вращение; ПКМ / Shift — перемещение детали
          this.panMode = (e.button === 2 || e.shiftKey);
          this.isDragging = !this.panMode;
          if (this.isDragging) {
            // Мгновенно: без автовращения и инерции — строго по руке
            this.autoSpin = false;
            if (this.owner) this.owner.autoSpin = false;
            this.velTheta = 0;
            this.velPhi = 0;
          }
        });
        on('pointermove', (e) => {
          if (!this._pointers.has(e.pointerId)) return;
          const p = pos(e);
          this._pointers.set(e.pointerId, p);
          if (this._pointers.size === 2) {
            const [a, b] = [...this._pointers.values()];
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            if (this._pinch > 0) this.zoomAtCursor(mid.x, mid.y, this._pinch / d);
            if (this._lastMid) this.panBy(mid.x - this._lastMid.x, mid.y - this._lastMid.y);
            this._pinch = d;
            this._lastMid = mid;
            return;
          }
          const dx = p.x - this._last.x, dy = p.y - this._last.y;
          this._last = p;
          this._moved += Math.abs(dx) + Math.abs(dy);
          if (this.panMode) {
            this.panBy(dx, dy);
            return;
          }
          if (!this.isDragging) return;
          // 1:1 Direct Manipulation: модель строго за направлением руки.
          // Курсор вправо — фронт модели вправо; курсор вверх — модель наклоняется
          // вверх (камера опускается, открывается базальная поверхность).
          this.targetTheta += dx * 0.007;
          this.targetPhi = this.clampPhi(this.targetPhi - dy * 0.007);
          // Строго по руке: во время перетаскивания — никакого отставания
          this.theta = this.targetTheta;
          this.phi = this.targetPhi;
          // Последний импульс — для мягкого затухания после отпускания
          this.velTheta = dx * 0.007;
          this.velPhi = -dy * 0.007;
        });
        const up = (e) => {
          this._pointers.delete(e.pointerId);
          if (this._pointers.size < 2) this._pinch = 0;
          if (this._pointers.size === 0) {
            this.isDragging = false;
            this.panMode = false;
          }
        };
        on('pointerup', up);
        on('pointercancel', up);
        // Зум в точку под курсором: строгие границы 4.2 … 18.0 — камера
        // не проваливается в полигоны, а крайние слои разборки приближаются точно.
        on('wheel', (e) => {
          e.preventDefault();
          const rect = c.getBoundingClientRect();
          this.zoomAtCursor(e.clientX - rect.left, e.clientY - rect.top, 1 + e.deltaY * 0.0011);
        }, { passive: false });
      }

      // Полное отключение слушателей — контроллер всегда ровно один на канвас
      destroy() {
        (this._bound || []).forEach(([type, fn, opts]) => {
          try { if (this.dom) this.dom.removeEventListener(type, fn, opts); } catch (_) { /* noop */ }
        });
        this._bound = [];
        if (this._pointers) this._pointers.clear();
        this.isDragging = false;
      }
    }

    // --- КЭШ РЕСУРСОВ: общие текстуры комнаты создаются один раз ---
    const ResourceCache = {
      _store: new Map(),
      texture(key, factory) {
        if (this._store.has(key)) return this._store.get(key);
        const tex = factory();
        this._store.set(key, tex);
        return tex;
      },
      clear() {
        this._store.forEach(t => { if (t && t.dispose) t.dispose(); });
        this._store.clear();
      }
    };

    // --- СТУДИЙНАЯ 3D-КОМНАТА: общая для изоляции деталей и 3D-мозга ---
    // Замкнутый зал 26 × 18 × 26 с каменными PBR-стенами (BackSide — стены
    // видны только изнутри и никогда не перекрывают модель снаружи), плиточным
    // полом на y = -5.2, подвесным светильником и объёмным конусом света.
    const StudioRoomBuilder = {
      FLOOR_Y: -5.2,
      CEIL_Y: 12.8,

      _rng(seed) {
        let s = seed >>> 0;
        return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      },

      // Карта нормалей из карты высот оператором Собеля (бесшовная по краям)
      _normalFromHeight(ctx, size, strength) {
        const src = ctx.getImageData(0, 0, size, size).data;
        const out = document.createElement('canvas');
        out.width = out.height = size;
        const octx = out.getContext('2d');
        const img = octx.createImageData(size, size);
        const h = (x, y) => {
          x = (x + size) % size; y = (y + size) % size;
          return src[(y * size + x) * 4] / 255;
        };
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const dx = (h(x + 1, y) - h(x - 1, y)) * strength;
            const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
            const len = Math.sqrt(dx * dx + dy * dy + 1);
            const i = (y * size + x) * 4;
            img.data[i] = Math.round((-dx / len * 0.5 + 0.5) * 255);
            img.data[i + 1] = Math.round((-dy / len * 0.5 + 0.5) * 255);
            img.data[i + 2] = Math.round((1 / len * 0.5 + 0.5) * 255);
            img.data[i + 3] = 255;
          }
        }
        octx.putImageData(img, 0, 0);
        return out;
      },

      _tex(canvas, repeatX, repeatY, srgb) {
        const t = new THREE.CanvasTexture(canvas);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(repeatX, repeatY);
        t.anisotropy = 4;
        if (srgb) t.encoding = THREE.sRGBEncoding;
        return t;
      },

      // Каменные блоки: альбедо + нормали + шероховатость 0.80–0.92
      _wallSet() {
        return ResourceCache.texture('studio:wall:v1', () => {
          const S = 512;
          const alb = document.createElement('canvas'); alb.width = alb.height = S;
          const hgt = document.createElement('canvas'); hgt.width = hgt.height = S;
          const rgh = document.createElement('canvas'); rgh.width = rgh.height = S;
          const a = alb.getContext('2d');
          const hc = hgt.getContext('2d');
          const rc = rgh.getContext('2d');
          const rnd = this._rng(0x51A7E);
          a.fillStyle = '#04070b'; a.fillRect(0, 0, S, S);
          hc.fillStyle = '#101010'; hc.fillRect(0, 0, S, S);
          rc.fillStyle = 'rgb(240,240,240)'; rc.fillRect(0, 0, S, S);
          const rows = 6, cols = 4;
          const bh = S / rows, bw = S / cols;
          for (let r = 0; r < rows; r++) {
            const off = (r % 2) * bw * 0.5;
            for (let c = -1; c < cols; c++) {
              const x = c * bw + off, y = r * bh;
              const sh = 17 + Math.floor(rnd() * 13);
              a.fillStyle = 'rgb(' + sh + ',' + (sh + 4) + ',' + (sh + 9) + ')';
              a.fillRect(x + 2, y + 2, bw - 4, bh - 4);
              // пятна выветривания
              for (let k = 0; k < 5; k++) {
                const px = x + 6 + rnd() * (bw - 12), py = y + 6 + rnd() * (bh - 12);
                const pr = 6 + rnd() * 26;
                const gr = a.createRadialGradient(px, py, 0, px, py, pr);
                gr.addColorStop(0, 'rgba(' + (sh + 16) + ',' + (sh + 20) + ',' + (sh + 24) + ',0.35)');
                gr.addColorStop(1, 'rgba(0,0,0,0)');
                a.fillStyle = gr;
                a.beginPath(); a.arc(px, py, pr, 0, Math.PI * 2); a.fill();
              }
              // микротрещины
              a.strokeStyle = 'rgba(0,0,0,0.45)';
              a.lineWidth = 1;
              for (let k = 0; k < 3; k++) {
                let cx = x + 8 + rnd() * (bw - 16), cy = y + 8 + rnd() * (bh - 16);
                a.beginPath(); a.moveTo(cx, cy);
                for (let s2 = 0; s2 < 4; s2++) {
                  cx += (rnd() - 0.5) * 26; cy += (rnd() - 0.5) * 20;
                  a.lineTo(cx, cy);
                }
                a.stroke();
              }
              // карта высот: блок светлее швов
              hc.fillStyle = 'rgb(' + (198 + Math.floor(rnd() * 24)) + ',0,0)';
              hc.fillRect(x + 2, y + 2, bw - 4, bh - 4);
              // карта шероховатости: матовая 0.80–0.92
              rc.fillStyle = 'rgb(' + (205 + Math.floor(rnd() * 24)) + ',' + (205 + Math.floor(rnd() * 24)) + ',0)';
              rc.fillRect(x + 2, y + 2, bw - 4, bh - 4);
            }
          }
          // мелкая зернистость камня
          for (let i = 0; i < 3600; i++) {
            const v = rnd() > 0.5 ? 255 : 0;
            a.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.015 + rnd() * 0.03) + ')';
            a.fillRect(rnd() * S, rnd() * S, 1.4, 1.4);
          }
          const normal = this._normalFromHeight(hc, S, 2.2);
          return {
            map: this._tex(alb, 2, 1.4, true),
            normalMap: this._tex(normal, 2, 1.4, false),
            roughnessMap: this._tex(rgh, 2, 1.4, false)
          };
        });
      },

      // Пол: тёмные плиты, шероховатость 0.70, metalness 0.08
      _floorSet() {
        return ResourceCache.texture('studio:floor:v1', () => {
          const S = 512;
          const alb = document.createElement('canvas'); alb.width = alb.height = S;
          const hgt = document.createElement('canvas'); hgt.width = hgt.height = S;
          const rgh = document.createElement('canvas'); rgh.width = rgh.height = S;
          const a = alb.getContext('2d');
          const hc = hgt.getContext('2d');
          const rc = rgh.getContext('2d');
          const rnd = this._rng(0x9F31C);
          a.fillStyle = '#05080c'; a.fillRect(0, 0, S, S);
          hc.fillStyle = '#0a0a0a'; hc.fillRect(0, 0, S, S);
          rc.fillStyle = 'rgb(178,178,178)'; rc.fillRect(0, 0, S, S);
          const cell = S / 2;
          for (let ty = 0; ty < 2; ty++) {
            for (let tx = 0; tx < 2; tx++) {
              const x = tx * cell, y = ty * cell;
              const sh = 14 + Math.floor(rnd() * 9);
              a.fillStyle = 'rgb(' + sh + ',' + (sh + 3) + ',' + (sh + 6) + ')';
              a.fillRect(x + 3, y + 3, cell - 6, cell - 6);
              for (let k = 0; k < 26; k++) {
                const px = x + 8 + rnd() * (cell - 16), py = y + 8 + rnd() * (cell - 16);
                const pr = 10 + rnd() * 60;
                const gr = a.createRadialGradient(px, py, 0, px, py, pr);
                gr.addColorStop(0, 'rgba(' + (sh + 12) + ',' + (sh + 16) + ',' + (sh + 20) + ',0.20)');
                gr.addColorStop(1, 'rgba(0,0,0,0)');
                a.fillStyle = gr;
                a.beginPath(); a.arc(px, py, pr, 0, Math.PI * 2); a.fill();
              }
              a.strokeStyle = 'rgba(0,0,0,0.35)'; a.lineWidth = 1;
              for (let k = 0; k < 2; k++) {
                let cx = x + 14 + rnd() * (cell - 28), cy = y + 14 + rnd() * (cell - 28);
                a.beginPath(); a.moveTo(cx, cy);
                for (let s2 = 0; s2 < 5; s2++) { cx += (rnd() - 0.5) * 42; cy += (rnd() - 0.5) * 34; a.lineTo(cx, cy); }
                a.stroke();
              }
              hc.fillStyle = 'rgb(210,0,0)'; hc.fillRect(x + 3, y + 3, cell - 6, cell - 6);
              rc.fillStyle = 'rgb(178,178,0)'; rc.fillRect(x + 3, y + 3, cell - 6, cell - 6);
              for (let k = 0; k < 220; k++) {
                const px = x + 4 + rnd() * (cell - 8), py = y + 4 + rnd() * (cell - 8);
                const v = 150 + rnd() * 100;
                rc.fillStyle = 'rgba(' + v + ',' + v + ',0,0.25)';
                rc.fillRect(px, py, 2, 2);
              }
            }
          }
          for (let i = 0; i < 4200; i++) {
            const v = rnd() > 0.55 ? 235 : 0;
            a.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.012 + rnd() * 0.028) + ')';
            a.fillRect(rnd() * S, rnd() * S, 1.6, 1.6);
          }
          const normal = this._normalFromHeight(hc, S, 1.5);
          return {
            map: this._tex(alb, 3, 3, true),
            normalMap: this._tex(normal, 3, 3, false),
            roughnessMap: this._tex(rgh, 3, 3, false)
          };
        });
      },

      _ceilingSet() {
        return ResourceCache.texture('studio:ceiling:v1', () => {
          const S = 256;
          const c = document.createElement('canvas'); c.width = c.height = S;
          const g = c.getContext('2d');
          g.fillStyle = '#070b11'; g.fillRect(0, 0, S, S);
          for (let i = 0; i < 900; i++) {
            g.fillStyle = 'rgba(120,150,180,' + (Math.random() * 0.03) + ')';
            g.fillRect(Math.random() * S, Math.random() * S, 1.5, 1.5);
          }
          return this._tex(c, 4, 4, true);
        });
      },

      build(scene) {
        const room = new THREE.Group();
        room.name = 'studio-room';
        const wallSet = this._wallSet();
        const floorSet = this._floorSet();

        // --- Стены: замкнутый бокс 26 × 18 × 26, side BackSide ---
        const wallMat = new THREE.MeshStandardMaterial({
          map: wallSet.map,
          normalMap: wallSet.normalMap,
          normalScale: new THREE.Vector2(0.85, 0.85),
          roughnessMap: wallSet.roughnessMap,
          roughness: 1.0,
          metalness: 0.02,
          color: 0xffffff,
          side: THREE.BackSide
        });
        const ceilMat = new THREE.MeshStandardMaterial({
          map: this._ceilingSet(),
          roughness: 0.96,
          metalness: 0.0,
          side: THREE.BackSide
        });
        const hiddenMat = new THREE.MeshBasicMaterial({ visible: false });
        const shell = new THREE.Mesh(
          new THREE.BoxGeometry(26, 18, 26),
          [wallMat, wallMat, ceilMat, hiddenMat, wallMat, wallMat]
        );
        shell.position.set(0, this.FLOOR_Y + 9, 0);
        shell.name = 'studio-walls';
        shell.receiveShadow = true;
        room.add(shell);

        // --- Пол: каменные плиты, принимает мягкую тень и световое пятно ---
        const floorMat = new THREE.MeshStandardMaterial({
          map: floorSet.map,
          normalMap: floorSet.normalMap,
          normalScale: new THREE.Vector2(0.6, 0.6),
          roughnessMap: floorSet.roughnessMap,
          roughness: 1.0,
          metalness: 0.08,
          color: 0xffffff
        });
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(26.2, 26.2), floorMat);
        floor.rotation.x = -Math.PI / 2;
        floor.position.y = this.FLOOR_Y;
        floor.receiveShadow = true;
        floor.name = 'studio-floor';
        room.add(floor);

        // --- Подвесной светильник: матовый чёрный плафон на двух шнурах ---
        const lampY = 4.8;
        const metal = new THREE.MeshStandardMaterial({
          color: 0x0d1117, roughness: 0.52, metalness: 0.62, side: THREE.DoubleSide
        });
        const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.95, 0.66, 40, 1, true), metal);
        shade.position.set(0, lampY, 0);
        shade.name = 'studio-lamp-shade';
        // Плафон не должен перекрывать собственный прожектор: иначе он
        // отбрасывает тень на всю сцену и свет сверху пропадает.
        shade.castShadow = false;
        room.add(shade);
        const cap = new THREE.Mesh(new THREE.CircleGeometry(0.22, 32), metal);
        cap.rotation.x = Math.PI / 2;
        cap.position.set(0, lampY + 0.33, 0);
        cap.castShadow = true;
        room.add(cap);
        const bulb = new THREE.Mesh(
          new THREE.SphereGeometry(0.15, 20, 16),
          new THREE.MeshStandardMaterial({ color: 0xfff5e4, emissive: 0xfff5e4, emissiveIntensity: 2.2, roughness: 0.4 })
        );
        bulb.position.set(0, lampY - 0.2, 0);
        room.add(bulb);
        const cordMat = new THREE.MeshBasicMaterial({ color: 0x1a232e });
        [-0.3, 0.3].forEach((dx) => {
          const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 7.6, 8), cordMat);
          cord.position.set(dx, lampY + 0.3 + 3.8, 0);
          room.add(cord);
        });

        // --- Главный прожектор из плафона строго вниз, в (0, 0, 0) ---
        // Мягкая студийная тень: 2048 на ПК и 1024 на мобильном GPU.
        const shadowSize = isMobilePerf() ? 1024 : 2048;
        const spot = new THREE.SpotLight(0xfff6e9, 2.4, 28, 0.62, 0.88, 1.4);
        spot.position.set(0, lampY, 0);
        spot.target.position.set(0, 0, 0);
        spot.castShadow = true;
        spot.shadow.mapSize.set(shadowSize, shadowSize);
        spot.shadow.camera.near = 1.5;
        spot.shadow.camera.far = 16;
        spot.shadow.bias = -0.0004;
        spot.shadow.normalBias = 0.025;
        spot.shadow.radius = 4;
        room.add(spot);
        room.add(spot.target);

        // --- Объёмный конус света: fresnel по краям + затухание книзу ---
        // Луч заканчивается над полом: мягкое затухание без яркого обода
        const coneH = 6.0;
        const coneMat = new THREE.ShaderMaterial({
          uniforms: {
            uColor: { value: new THREE.Color(0xffe9c9) },
            uOpacity: { value: 0.16 },
            uHeight: { value: coneH }
          },
          vertexShader: [
            'varying vec3 vN;',
            'varying vec3 vV;',
            'varying float vY;',
            'void main() {',
            '  vec4 wp = modelMatrix * vec4(position, 1.0);',
            '  vN = normalize(mat3(modelMatrix) * normal);',
            '  vV = normalize(cameraPosition - wp.xyz);',
            '  vY = position.y;',
            '  gl_Position = projectionMatrix * viewMatrix * wp;',
            '}'
          ].join('\n'),
          fragmentShader: [
            'uniform vec3 uColor;',
            'uniform float uOpacity;',
            'uniform float uHeight;',
            'varying vec3 vN;',
            'varying vec3 vV;',
            'varying float vY;',
            'void main() {',
            '  float edge = 1.0 - abs(dot(normalize(vN), normalize(vV)));',
            '  edge = pow(clamp(edge, 0.0, 1.0), 2.4);',
            '  float hf = clamp((vY + uHeight * 0.5) / uHeight, 0.0, 1.0);',
            '  float fade = pow(1.0 - hf, 1.25);',
            '  float a = edge * fade * uOpacity;',
            '  gl_FragColor = vec4(uColor * a, a);',
            '}'
          ].join('\n'),
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide
        });
        const cone = new THREE.Mesh(new THREE.ConeGeometry(3.4, coneH, 64, 1, true), coneMat);
        cone.position.set(0, lampY - coneH / 2, 0);
        cone.renderOrder = 3;
        cone.name = 'studio-light-cone';
        room.add(cone);

        scene.add(room);
        return room;
      }
    };

    class Brain3DViewer {
      constructor(canvas, labelsBox) {
        this.canvas = canvas;
        this.labelsBox = labelsBox;
        this.ready = false;
        this.autoSpin = true;
        this.damping = 0.9;
        // Эталонное управление 1:1 (OrbitControls1to1) — создаётся в build()
        this.controls = null;
        this.theta = 0.5;
        this.phi = 1.22;
        this.radius = 7.5;
        this.targetRadius = 7.5;
        this.structures = {};
        this.pathCurves = {};
        this.impulses = [];
        this.pickables = [];
        this.labels = [];
        this.hemiMeshes = [];
        this.eyes = [];
        this.onPick = null;
        this.scene = 'impulse';
        this.stimSide = 'left';
        this.pupilAnim = 0;     // 0..1..0 для демонстрации миоза
        this.eyeTargetY = 0;    // целевой поворот глазных яблок (ориентировочный рефлекс)
        this._dragging = false;
        this._lastW = 0;
        this._lastH = 0;
        // 3D-сцена хранится ОТДЕЛЬНО от имени сценария (this.scene) —
        // иначе renderer.render() получает строку и модель не рисуется вовсе
        this.scene3D = null;
        this.leaderSvg = null;
        this.hoverLabel = null;
        // Анимация раздвига латеральной борозды (0..1, сглаживается в applyAnimatedState)
        this.latT = 0;
        this.explodeTarget = 0;
        this.explodeT = 0;
        this.explodeE = 0;
        this._explodeLanes = null;
        this._explodeSpan = 16;
        // Сглаженная камера (маслянистое управление)
        this.thetaCur = this.theta;
        this.phiCur = this.phi;
        this.radiusCur = this.radius;
        // Какие зоны подписаны по умолчанию в каждом сценарии (8–10 крупных)
        this.primaryByScene = {
          impulse: ['eye', 'opticNerve', 'chiasma', 'opticTract', 'lgn', 'radiation', 'v1', 'cerebellum', 'thalamus', 'lobe_occipital'],
          pupil: ['eye', 'opticNerve', 'chiasma', 'pretectal', 'edingerWestphal', 'colliculi', 'brainstem', 'thalamus', 'midbrain', 'lobe_temporal'],
          orient: ['eye', 'colliculi', 'pretectal', 'v5mt', 'dorsal', 'v1', 'radiationSuperior', 'cerebellum', 'brainstem', 'lgn']
        };
      }

      // ---------- АТМОСФЕРНАЯ 3D-КОМНАТА ----------
      // Единый StudioRoomBuilder: каменные PBR-стены BackSide, плиточный пол
      // на y = -5.2, подвесной светильник с прожектором и объёмным конусом.
      _buildRoom() {
        const room = StudioRoomBuilder.build(this.scene3D);
        this.room = room;
        return room;
      }

      // ---------- ПОСТРОЕНИЕ СЦЕНЫ ----------
      build() {
        if (typeof THREE === 'undefined') return false;
        const W = this.canvas.clientWidth || 900;
        const H = this.canvas.clientHeight || 620;

        if (!this.renderer) {
          this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
          this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobilePerf() ? 1.5 : 1.75));
          this.renderer.outputEncoding = THREE.sRGBEncoding;
          this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
          this.renderer.toneMappingExposure = 1.15;
          // Тени включены и на мобильных: карта меньше, но рельеф сохраняется.
          this.renderer.shadowMap.enabled = true;
          this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
          // ВАЖНО: объект сцены не пересекается с именем сценария (this.scene)
          this.scene3D = new THREE.Scene();
          // Мягкий объёмный фоновый градиент глубокой тёмной студии
          const bgC = document.createElement('canvas');
          bgC.width = bgC.height = 512;
          const bgCtx = bgC.getContext('2d');
          const bgGrad = bgCtx.createRadialGradient(256, 200, 24, 256, 256, 400);
          bgGrad.addColorStop(0, '#122032');
          bgGrad.addColorStop(0.5, '#0a1322');
          bgGrad.addColorStop(1, '#04070d');
          bgCtx.fillStyle = bgGrad;
          bgCtx.fillRect(0, 0, 512, 512);
          this.scene3D.background = new THREE.CanvasTexture(bgC);
          this.scene3D.fog = new THREE.FogExp2(0x04070d, 0.017);
          // Атмосферная комната: пол, стены, подвесной светильник
          this._buildRoom();
          // Безопасное ближнее поле: near = 0.1 — геометрия не срезается при зуме
          this.camera3 = new THREE.PerspectiveCamera(42, (W > 0 && H > 0) ? (W / H) : 1.45, 0.1, 2000);

          // === СТУДИЙНАЯ СВЕТОСХЕМА: мягкий верхний прожектор + скульптурный ключ ===
          // Заполнение неба/пола вместо плоского ambient: сохраняет объём в бороздах.
          const hemi = new THREE.HemisphereLight(0xbcd7ff, 0x1e2638, 0.65);
          hemi.position.set(0, 12, 0);
          this.scene3D.add(hemi);
          // Скульптурный ключевой свет: выявляет извилины и грани структур.
          const key = new THREE.DirectionalLight(0x7dd3fc, 1.05);
          key.position.set(6.5, 4.5, 5.5);
          key.castShadow = true;
          const shadowSize = isMobilePerf() ? 1024 : 2048;
          key.shadow.mapSize.set(shadowSize, shadowSize);
          key.shadow.camera.near = 0.5;
          key.shadow.camera.far = 30;
          key.shadow.camera.left = -9;
          key.shadow.camera.right = 9;
          key.shadow.camera.top = 9;
          key.shadow.camera.bottom = -9;
          key.shadow.bias = -0.0005;
          key.shadow.normalBias = 0.02;
          key.shadow.radius = 4;
          this.scene3D.add(key);
          // Холодный контровой свет: отделяет препарат от каменной стены.
          const rim = new THREE.DirectionalLight(0xc4b5fd, 0.95);
          rim.position.set(-5.0, 3.5, -6.5);
          this.scene3D.add(rim);
        }

        // Очистка предыдущей модели
        if (this.model) {
          this.scene3D.remove(this.model);
          this.model.traverse(o => {
            if (o.geometry) o.geometry.dispose();
            if (o.material) {
              if (Array.isArray(o.material)) o.material.forEach(m => m.dispose());
              else o.material.dispose();
            }
          });
        }
        this.labels = [];
        this.hoverLabel = null;
        this.leaderSvg = null;
        if (this.labelsBox) this.labelsBox.innerHTML = '';
        this.structures = {};
        this.pathCurves = {};
        this.impulses = [];
        this.pickables = [];
        this.hemiMeshes = [];
        this.eyes = [];

        this.model = new THREE.Group();
        this.scene3D.add(this.model);

        this.buildHemispheres();
        this.buildBrainstem();
        this.buildEyes();
        this.buildOpticPathways();
        this.buildChiasmFibers();
        this.buildSubcortical();
        this.buildLGNLayers();
        this.buildRadiations();
        this.buildRadiationSplit();
        this.buildCortex();
        this.buildRetinaBowl();
        this.buildDiencephalon();
        this.buildCerebellumFossa();
        this.buildMedialStructures();
        this.buildCortexRelief();
        this.buildOccipitalPole();
        this.buildStreams();

        // Свечение проводящих путей + стартовая прозрачность коры 0.38:
        // сквозь матовую оболочку чётко просвечивают тракты, ядра и борозды
        this.glowPathways();
        this.setCortexOpacity(0.38);

        // Гарантированная видимость: внутренние структуры — матовые, depthWrite=true;
        // внешняя кора — renderOrder=1, depthWrite=false (внутренности просвечивают)
        this.enforceVisibilityPolicy();
        this.finishMaterials();
        // План горизонтальной разборки всего мозга (до нормализации масштаба)
        this.buildExplodePlan();

        // Нормализация масштаба: мозг вписан в кадр (радиус 2.7 при камере 8.2)
        // Зум 4.2 … 18.0 никогда не проваливается сквозь полигоны.
        const bbox = new THREE.Box3().setFromObject(this.model);
        const bs = bbox.getBoundingSphere(new THREE.Sphere());
        const r0 = Math.max(0.001, bs.radius);
        const modelScale = 2.7 / r0;
        this.model.scale.setScalar(modelScale);
        // Строгая привязка орбиты к центру мозга: геометрический центр — ровно (0, 0, 0)
        const modelCenter = bbox.getCenter(new THREE.Vector3()).multiplyScalar(modelScale);
        this.model.position.copy(modelCenter).multiplyScalar(-1);
        // Все ткани отбрасывают и принимают мягкую тень; uv2 нужен для aoMap.
        this.model.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = true;
          o.receiveShadow = true;
          const g = o.geometry;
          if (g && g.attributes && g.attributes.uv && !g.attributes.uv2) {
            g.setAttribute('uv2', g.attributes.uv);
          }
        });

        // Полоса разборки обязана целиком входить в кадр при maxRadius = 11.5:
        // сжимаем шаг дорожек, если ряд получился шире видимой области.
        if (this._explodeSpan) {
          const spanW = this._explodeSpan * modelScale;
          const maxSpanW = 2 * 11.5 * Math.tan((42 * Math.PI / 180) / 2) * 1.6 * 0.80;
          const f = spanW > maxSpanW ? maxSpanW / spanW : 1;
          if (f < 1) {
            this.pickables.forEach((m) => {
              if (m.userData._explodeShift) m.userData._explodeShift *= f;
            });
            if (this._explodeLanes) this._explodeLanes.forEach((l) => { l.x *= f; l.w *= f; });
            this._explodeSpan *= f;
          }
        }

        // Эталонное управление 1:1: орбита вокруг центра модели, панорама — modelGroup.position
        if (this.controls) this.controls.destroy();
        this.controls = new OrbitControls1to1(this.canvas, this.model, {
          minRadius: 4.8, maxRadius: 11.5, radius: 7.5,
          theta: 0.55, phi: 1.15, fov: 42, autoSpin: this.autoSpin, owner: this,
          zoomPan: false, panLimit: 0, panEnabled: false
        });
        // Камера всегда смотрит строго в (0, 0, 0) — центр мозга
        this.controls.target.set(0, 0, 0);
        this.resetCamera();
        this._homeTarget = new THREE.Vector3(0, 0, 0);
        this.ready = true;
        return true;
      }

      // Политика видимости частей мозга (коммерческое качество рендера)
      enforceVisibilityPolicy() {
        const containers = /eye|sclera|cornea|retina|sheath|capsule|vitreous/i;
        this.pickables.forEach((mesh) => {
          const hemi = this.hemiMeshes.indexOf(mesh) >= 0;
          const key = mesh.userData && mesh.userData.key ? String(mesh.userData.key) : '';
          mesh.visible = true;
          mesh.frustumCulled = false;
          mesh.traverse((o) => {
            if (!o.isMesh) return;
            o.visible = true;
            o.frustumCulled = false;
            // Мягкая тень от левитирующего мозга на каменном полу комнаты
            o.castShadow = true;
            o.renderOrder = hemi ? 1 : 10;
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            mats.forEach((mat) => {
              if (!mat) return;
              if (hemi) {
                // Внешняя кора: рисуется первой (renderOrder 1), без записи глубины
                mat.opacity = this.cortexAlpha !== undefined ? this.cortexAlpha : 0.38;
                mat.transparent = mat.opacity < 0.999;
                mat.depthWrite = mat.opacity >= 0.999;
              } else {
                mat.depthWrite = true;
                if (!containers.test(key)) {
                  // Внутренние структуры: плотные матовые ткани без «стеклянности»
                  mat.opacity = 1;
                  mat.transparent = false;
                } else {
                  mat.opacity = Math.max(0.45, mat.opacity !== undefined ? mat.opacity : 0.6);
                }
                if (mat.emissiveIntensity !== undefined) mat.emissiveIntensity = 0.03;
                // Тракты и ядра — глубокие матовые тона: кора остаётся главным
                // объектом, а волокна лишь мягко просвечивают сквозь неё.
                if (!containers.test(key) && !mat.userData.__dimmed && mat.color) {
                  mat.color.multiplyScalar(0.82);
                  mat.userData.__dimmed = true;
                }
              }
              mat.needsUpdate = true;
            });
          });
        });
      }

      // Финальная матовая доводка ВСЕХ материалов мозга, включая вспомогательные
      // трубки без ключей, которые не попадают в pickables и раньше «светились».
      finishMaterials() {
        const seen = new Set();
        // Карта «есть ли ключ у объекта или его предка»: декоративные трубки
        // без ключей (дубли борозд, случайные волокна) скрываем — они торчали
        // сквозь кору и превращали препарат в «клубок».
        const keyedChain = (o) => {
          let p = o;
          while (p && p !== this.model) {
            if (p.userData && p.userData.key) return true;
            p = p.parent;
          }
          return false;
        };
        this.model.traverse((o) => {
          if (!o.isMesh || !o.material) return;
          if (this.hemiMeshes.indexOf(o) >= 0) return;
          if (!keyedChain(o)) { o.visible = false; return; }
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((mat) => {
            if (!mat || seen.has(mat)) return;
            seen.add(mat);
            mat.roughness = Math.min(0.82, Math.max(0.72, mat.roughness !== undefined ? mat.roughness : 0.78));
            mat.metalness = 0.03;
            if (mat.emissiveIntensity !== undefined) mat.emissiveIntensity = Math.min(0.04, mat.emissiveIntensity);
            if (mat.color && !mat.userData.__dimmed) {
              mat.color.multiplyScalar(0.82);
              mat.userData.__dimmed = true;
            }
            // Плотные ткани: без стеклянной прозрачности
            if (mat.opacity !== undefined && mat.opacity < 0.999) {
              mat.opacity = 1;
              mat.transparent = false;
            }
            mat.depthWrite = true;
            mat.needsUpdate = true;
          });
        });
      }

      tissue(color, opacity, opts = {}) {
        // Только MeshStandardMaterial: transmission/clearcoat превращали ткани
        // в «стекло» и делали внутренние структуры невидимыми.
        // Кора: мягкий тёплый тон без жёсткого затемнения muteHex — иначе
        // полупрозрачная оболочка читалась как тёмное стекло.
        let baseColor = muteHex(color);
        if (opts.tex === 'cortex') {
          const c = new THREE.Color(color);
          const hsl = {};
          c.getHSL(hsl);
          c.setHSL(hsl.h, hsl.s * 0.55, Math.min(0.52, hsl.l * 0.8 + 0.08));
          baseColor = c.getHex();
        }
        const base = {
          // Глубокие приглушённые тёмные тона + МАТОВОСТЬ без «масляного» глянца.
          // convertSRGBToLinear: иначе тёмные hex-тона рендерятся заметно светлее
          // и тракты «выгорают» в белые трубки под студийным светом.
          color: new THREE.Color(baseColor).convertSRGBToLinear(),
          transparent: opacity < 0.999,
          opacity,
          // §4: строго матовые ткани — без «масляного» глянца и сильных бликов
          roughness: Math.min(0.82, Math.max(0.72, opts.roughness !== undefined ? opts.roughness : 0.78)),
          metalness: 0.03,
          side: THREE.DoubleSide,
          // Полупрозрачные ткани не пишут глубину — иначе они «съедают» внутренние структуры
          depthWrite: opacity >= 0.9
        };
        const m = new THREE.MeshStandardMaterial(base);
        if (opts.emissive !== undefined) {
          m.emissive = new THREE.Color(opts.emissive);
          // Минимальная подсветка 0.04–0.08 — только для акцентных структур
          m.emissiveIntensity = Math.min(0.05, opts.emissiveIntensity !== undefined ? opts.emissiveIntensity : 0.04);
        }
        // Процедурные карты: normalMap + roughnessMap (+ карта высот как bump)
        if (opts.tex) {
          const set = opts.tex === 'cortex' ? BioTextures.cortex()
            : opts.tex === 'folia' ? BioTextures.cerebellum()
            : BioTextures.fibrous(opts.fiberKind || 'long');
          const detail = (opts.tex === 'cortex' && BioTextures.cortexDetail) ? BioTextures.cortexDetail() : set;
          m.normalMap = detail.normalMap;
          m.normalScale = (detail.normalScale || set.normalScale).clone();
          m.roughnessMap = detail.roughnessMap;
          m.aoMap = detail.aoMap || set.aoMap || null;
          m.aoMapIntensity = 0.55;
          m.bumpMap = detail.roughnessMap;
          m.bumpScale = opts.bump !== undefined ? opts.bump : 0.03;
          if (opts.tex === 'cortex') {
            // Кора: строго матовая поверхность + усиленный рельеф извилин и борозд
            m.normalScale.set(3.1, 3.1);
            m.bumpScale = opts.bump !== undefined ? opts.bump : 0.06;
            m.roughnessMap = null;           // без «стеклянных» бликов от карты
            m.roughness = 0.8;
            m.metalness = 0.03;
            m.emissive = new THREE.Color(0x4a332c);
            m.emissiveIntensity = 0.18;
            // Цветовой рисунок извилин/борозд поверх матовой ткани
            if (detail.albedoMap) {
              m.map = detail.albedoMap;
              m.map.repeat.set(2.2, 2.2);
            }
          }
        } else {
          // Мягкий микрорельеф (bump) для мелких ядер
          m.bumpMap = noiseTexture();
          m.bumpScale = opts.bump !== undefined ? opts.bump : 0.012;
        }
        return m;
      }

      // Кликабельная структура + опциональная подпись
      addPart(key, mesh, label, sub, opts = {}) {
        mesh.userData.key = key;
        mesh.userData.label = label;
        mesh.userData.sub = sub || '';
        this.model.add(mesh);
        this.pickables.push(mesh);
        this.structures[key] = mesh;
        if (opts.hemi) this.hemiMeshes.push(mesh);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        // 100% видимость: объект всегда в кадре и всегда рисуется
        mesh.visible = true;
        mesh.frustumCulled = false;
        mesh.renderOrder = opts.hemi ? 1 : 2;
        if (label && opts.labelPos) this.addLabel(label, opts.labelPos, sub, { key });
        return mesh;
      }

      // Умная подпись: выноска + маркер-точка; текст проявляется по сценарию / наведению / зуму
      addLabel(text, pos, sub, opts = {}) {
        if (!this.labelsBox) return;
        if (!this.leaderSvg) {
          this.leaderSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          this.leaderSvg.setAttribute('class', 'brain3d-leaders');
          this.labelsBox.appendChild(this.leaderSvg);
        }
        const key = opts.key || ('lbl_' + String(text || '').toLowerCase().replace(/[^a-zа-я0-9]+/gi, '_'));
        const el = document.createElement('div');
        el.className = 'brain3d-label';
        el.innerHTML = `${text || ''}${sub ? ` <span class="lbl-sub">${sub}</span>` : ''}`;
        if (sub) el.title = sub;
        this.labelsBox.appendChild(el);
        // Маркер-точка на месте структуры (подпись проявляется при наведении)
        const dot = document.createElement('div');
        dot.className = 'brain3d-marker';
        this.labelsBox.appendChild(dot);
        // Тонкая выноска (leader line) от маркера к подписи
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('stroke', 'rgba(168, 85, 247, 0.85)');
        line.setAttribute('stroke-width', '1');
        this.leaderSvg.appendChild(line);
        const L = {
          el, dot, line, key,
          pos: pos && pos.clone ? pos.clone() : new THREE.Vector3(pos.x, pos.y, pos.z),
          a: 0, w: 0, h: 0, sx: 0, sy: 0, ax: 0, ay: 0, tx: 0, ty: 0,
          occl: false, want: false, _init: false, _depth: 1
        };
        this.labels.push(L);
        dot.addEventListener('mouseenter', () => { this.hoverLabel = L; });
        dot.addEventListener('mouseleave', () => { if (this.hoverLabel === L) this.hoverLabel = null; });
        dot.addEventListener('click', () => { if (this.onPick) this.onPick(key); });
      }

      // Полушария: лобная, теменная, височная, затылочная доли (полупрозрачный силуэт)
      buildHemispheres() {
        // Глубокие приглушённые тона коры: матовый серо-розовый, бежево-терракотовый,
        // тёмно-фиолетовый и нейро-циан — единая «анатомическая» гамма без пёстрых пятен.
        // Единая тёплая гамма коры: доли не распадаются на разноцветные лепестки,
        // а сливаются в непрерывный анатомический силуэт полушария.
        const lobes = [
          { key: 'lobe_frontal',  name: 'Лобная доля',   sub: 'Lobus frontalis',   c: 0xd8b3a8, x: 1.55, y: 1.0,  z: 1.35, sx: 1.78, sy: 1.55, sz: 1.7 },
          { key: 'lobe_parietal', name: 'Теменная доля', sub: 'Lobus parietalis',  c: 0xd3b49c, x: 1.68, y: 1.12, z: -0.5, sx: 1.84, sy: 1.64, sz: 1.92 },
          { key: 'lobe_temporal', name: 'Височная доля', sub: 'Lobus temporalis',  c: 0xc79b86, x: 1.72, y: -0.68, z: 0.15, sx: 1.7,  sy: 1.18, sz: 1.82 },
          { key: 'lobe_occipital',name: 'Затылочная доля',sub: 'Lobus occipitalis',c: 0xbfa9c0, x: 1.55, y: 0.68, z: -2.5, sx: 1.6,  sy: 1.5,  sz: 1.62 }
        ];
        // Геометрия долей — база для привязки борозд к поверхности коры
        this._lobes = [];
        [1, -1].forEach(side => {
          lobes.forEach(L => {
            // Точки борозд привязываются к единой оболочке (см. ниже), а не к прокси
            // Невидимые «доли»-прокси: используются только для кликов, подписей
            // и разборки. Видимый силуэт коры — единая оболочка полушария ниже.
            const geo = sphereGeo(1, 64, 48);
            const mesh = new THREE.Mesh(geo, this.tissue(L.c, 1.0, { roughness: 0.88, tex: 'cortex' }));
            mesh.material.visible = false;
            mesh.position.set(L.x * side, L.y, L.z);
            mesh.scale.set(L.sx, L.sy, L.sz);
            this.addPart(L.key, mesh, L.name, L.sub, {
              hemi: true,
              labelPos: new THREE.Vector3(L.x * side, L.y + L.sy * 0.8, L.z)
            });
          });

          // === ЕДИНАЯ КОРА ПОЛУШАРИЯ: гладкая анатомическая оболочка ===
          // Извилины и борозды создаёт карта нормалей, а не «лохматая» геометрия.
          const shellGeo = sphereGeo(1, 192, 144);
          const pos = shellGeo.attributes.position;
          const v = new THREE.Vector3();
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i);
            const z = v.z;
            // Лобный полюс уже, затылочный — вытянут, основание уплощено
            v.x *= 1 - 0.10 * Math.max(0, z);
            v.y *= 1 - 0.07 * Math.max(0, z);
            v.z *= 1 + 0.07 * Math.max(0, -z);
            if (v.y < -0.55) v.y = -0.55 + (v.y + 0.55) * 0.5;
            // Медиальная поверхность уплощена — читается продольная щель
            if (v.x * side < 0) v.x *= 0.76;
            // Крупные долевые выпуклости (низкая частота, без «лохматости»)
            const bulge = 1 + 0.035 * Math.sin(z * Math.PI * 2.4 + 1.1) + 0.022 * Math.cos(v.y * Math.PI * 2.0);
            v.x *= bulge; v.y *= bulge; v.z *= bulge;
            pos.setXYZ(i, v.x, v.y, v.z);
          }
          pos.needsUpdate = true;
          shellGeo.computeVertexNormals();
          const shell = new THREE.Mesh(shellGeo, this.tissue(0xb08a80, 1.0, { roughness: 0.89, tex: 'cortex', bump: 0.06 }));
          shell.position.set(1.98 * side, 0.28, 0.15);
          shell.scale.set(2.16, 1.94, 3.08);
          shell.userData.key = side > 0 ? 'cortex_r' : 'cortex_l';
          shell.userData.noPick = true;
          shell.castShadow = true;
          shell.receiveShadow = true;
          this.model.add(shell);
          this.pickables.push(shell);
          this.hemiMeshes.push(shell);
          this.structures[shell.userData.key] = shell;
          // Геометрия для привязки борозд — точно по видимой оболочке
          this._lobes.push({ s: side, x: 1.98, y: 0.28, z: 0.15, sx: 2.16, sy: 1.94, sz: 3.08 });
        });
      }

      // Ствол мозга и средний мозг
      buildBrainstem() {
        const stem = new THREE.Mesh(this.relief(new THREE.CylinderGeometry(0.85, 0.55, 3.2, 128, 96), 0.055, 9.0, 2.2), this.tissue(0xd6455a, 0.72, { roughness: 0.46, tex: 'fibrous' }));
        stem.position.set(0, -1.85, -0.6);
        stem.rotation.x = 0.18;
        this.addPart('brainstem', stem, 'Ствол мозга', 'Truncus encephali', {
          labelPos: new THREE.Vector3(0, -2.9, -0.6)
        });

        const mid = new THREE.Mesh(this.relief(sphereGeo(0.95, 128, 96), 0.07, 8.0, 3.9), this.tissue(0xe0759a, 0.8, { roughness: 0.42, tex: 'fibrous' }));
        mid.position.set(0, -0.95, -1.15);
        mid.scale.set(1.15, 0.85, 1.0);
        this.addPart('midbrain', mid, 'Средний мозг', 'Mesencephalon', {
          labelPos: new THREE.Vector3(0, -0.45, -1.15)
        });
      }

      // Два глазных яблока спереди (с радужкой и зрачком для рефлекса)
      buildEyes() {
        [1, -1].forEach(side => {
          const g = new THREE.Group();
          g.position.set(2.25 * side, 0.15, 3.55);
          // Реальный масштаб: глазное яблоко ≈ 24 мм при ширине мозга ≈ 140 мм
          g.scale.setScalar(0.55);

          const sclera = new THREE.Mesh(
            this.relief(sphereGeo(0.9, 128, 96), 0.012, 8.0, side * 3.7),
            this.tissue(0xe8eef7, 0.62, { roughness: 0.28, tex: 'fibrous' })
          );
          sclera.userData.key = 'eye';
          sclera.userData.label = 'Глазное яблоко';
          sclera.userData.sub = 'Bulbus oculi';
          this.pickables.push(sclera);
          g.add(sclera);

          // Сосудистая оболочка и сетчатка (видны сквозь склеру)
          const choroid = new THREE.Mesh(
            sphereGeo(0.85, 96, 72),
            this.tissue(0x8b1a2b, 0.55, { roughness: 0.45, tex: 'long' })
          );
          g.add(choroid);
          const retinaMesh = new THREE.Mesh(
            sphereGeo(0.8, 96, 72, Math.PI * 0.5, Math.PI, Math.PI * 0.2, Math.PI * 0.6),
            this.tissue(0x00c8d8, 0.55, { roughness: 0.4, tex: 'radial' })
          );
          retinaMesh.rotation.y = Math.PI;
          g.add(retinaMesh);

          // Радужка: объёмное кольцо с волокнистым рельефом + зрачок
          const iris = new THREE.Mesh(
            new THREE.RingGeometry(0.24, 0.62, 96),
            this.tissue(0x2fa8c9, 0.95, { roughness: 0.5, tex: 'radial' })
          );
          iris.position.set(0, 0, 0.82);
          g.add(iris);

          const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.26, 64), new THREE.MeshBasicMaterial({ color: 0x05070c, transparent: true, opacity: 0.98 }));
          pupil.position.set(0, 0, 0.83);
          g.add(pupil);

          // Хрусталик (двояковыпуклая линза позади радужки)
          const lensMesh = new THREE.Mesh(
            sphereGeo(0.34, 64, 48),
            this.tissue(0xd8ecff, 0.42, { roughness: 0.12, tex: 'rings' })
          );
          lensMesh.scale.set(0.55, 1, 1);
          lensMesh.position.set(0, 0, 0.5);
          g.add(lensMesh);

          const cornea = new THREE.Mesh(
            this.relief(sphereGeo(0.42, 96, 72, 0, Math.PI * 2, 0, Math.PI * 0.55), 0.008, 12, side * 5.1),
            this.tissue(0x9fe0f7, 0.4, { roughness: 0.12, tex: 'long' })
          );
          cornea.position.set(0, 0, 0.72);
          cornea.rotation.x = Math.PI / 2;
          g.add(cornea);

          g.userData.pupil = pupil;
          g.userData.iris = iris;
          g.userData.side = side;
          this.model.add(g);
          this.eyes.push(g);
          this.addLabel(side > 0 ? 'Правый глаз' : 'Левый глаз', new THREE.Vector3(2.25 * side, 0.85, 4.05), 'Bulbus oculi', { key: 'eye' });
        });
      }

      // Тонкая трубка по точкам (кривая Безье/Катмулл)
      tube(points, radius, color, opacity, key, label, sub, opts = {}) {
        const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p[0], p[1], p[2])));
        // Плотная сетка + волокнистая карта нормалей: пучок выглядит как фасцикулы
        const geo = new THREE.TubeGeometry(curve, opts.tubular || 96, radius, opts.radial || 20, false);
        const mesh = new THREE.Mesh(geo, this.tissue(color, opacity, {
          roughness: opts.roughness !== undefined ? opts.roughness : 0.86,
          tex: opts.tex || 'fibrous',
          fiberKind: opts.fiberKind || 'long',
          emissive: opts.emissive !== undefined ? opts.emissive : color,
          emissiveIntensity: opts.emissiveIntensity !== undefined ? opts.emissiveIntensity : 0.05
        }));
        if (key) {
          mesh.userData.key = key;
          mesh.userData.label = label;
          this.model.add(mesh);
          this.pickables.push(mesh);
          this.structures[key] = mesh;
        } else {
          this.model.add(mesh);
        }
        if (label && opts.labelPos) this.addLabel(label, opts.labelPos, sub, { key });
        return { mesh, curve };
      }

      // Зрительные нервы, хиазма (с перекрёстом), тракты
      buildOpticPathways() {
        const eyes = [1, -1];
        eyes.forEach(side => {
          const ex = 2.25 * side;
          // N. opticus
          const nerve = this.tube([
            [ex, 0.15, 3.35], [ex * 0.72, 0.0, 2.75], [ex * 0.42, -0.15, 2.35], [0.28 * side, -0.2, 2.15]
          ], 0.15, 0xf5c542, 0.85, 'opticNerve', side > 0 ? 'Зрительный нерв (R)' : 'Зрительный нерв (L)', 'N. opticus (CN II)', {
            labelPos: new THREE.Vector3(ex * 0.7, 0.75, 2.85)
          });
          this.pathCurves['nerve' + side] = nerve.curve;
        });

        // Chiasma opticum — X-образный перекрёст носовых волокон (перекрещиваются) и височных (прямые)
        const chiasma = new THREE.Mesh(sphereGeo(0.34, 28, 22), this.tissue(0x00ff9d, 0.9, { roughness: 0.3 }));
        chiasma.position.set(0, -0.2, 2.05);
        chiasma.scale.set(1.25, 0.85, 1.0);
        this.addPart('chiasma', chiasma, 'Зрительный перекрёст', 'Chiasma opticum', {
          labelPos: new THREE.Vector3(0, 0.75, 2.05)
        });
        // Перекрещивающиеся носовые волокна
        const crossL = this.tube([[0.28, -0.2, 2.15], [0, -0.28, 1.95], [-1.15, -0.42, 1.3]], 0.08, 0x00ff9d, 0.8, null);
        const crossR = this.tube([[-0.28, -0.2, 2.15], [0, -0.28, 1.95], [1.15, -0.42, 1.3]], 0.08, 0x00ff9d, 0.8, null);
        this.pathCurves.crossL = crossL.curve;
        this.pathCurves.crossR = crossR.curve;

        // Tractus opticus (к ЛКТ)
        eyes.forEach(side => {
          const tract = this.tube([
            [0.28 * side, -0.2, 2.1], [1.0 * side, -0.38, 1.5], [1.5 * side, -0.48, 1.0], [1.72 * side, -0.52, 0.72]
          ], 0.12, 0xf5c542, 0.85, 'opticTract', side > 0 ? 'Зрительный тракт (R)' : 'Зрительный тракт (L)', 'Tractus opticus', {
            labelPos: new THREE.Vector3(1.35 * side, 0.25, 1.3)
          });
          this.pathCurves['tract' + side] = tract.curve;
        });
      }

      // Подкорковые ядра: ЛКТ, верхние холмики, претектальная область, ядра Эдингера-Вестфаля
      buildSubcortical() {
        [1, -1].forEach(side => {
          // Латеральное коленчатое тело (ЛКТ) таламуса
          const lgn = new THREE.Mesh(
            this.relief(sphereGeo(0.42, 128, 96), 0.06, 9.5, side * 1.7 + 4.1, { sulci: 0.45 }),
            this.tissue(0x00f0ff, 0.9, { roughness: 0.32, tex: 'fibrous', fiberKind: 'radial' })
          );
          lgn.position.set(1.72 * side, -0.52, 0.7);
          lgn.scale.set(1.15, 0.85, 1.25);
          this.addPart('lgn', lgn, side > 0 ? 'ЛКТ (R)' : 'ЛКТ (L)', 'Corpus geniculatum laterale', {
            labelPos: new THREE.Vector3(2.35 * side, -0.35, 0.7)
          });
          this.pathCurves['lgn' + side] = new THREE.CatmullRomCurve3([
            new THREE.Vector3(1.72 * side, -0.52, 0.7)
          ]);

          // Верхние холмики четверохолмия (Colliculi superiores)
          const col = new THREE.Mesh(
            this.relief(sphereGeo(0.3, 96, 72), 0.055, 11.0, side * 2.9 + 1.3),
            this.tissue(0xf43f5e, 0.9, { roughness: 0.36, tex: 'fibrous' })
          );
          col.position.set(0.72 * side, -1.05, -1.55);
          this.addPart('colliculi', col, side > 0 ? 'Верхний холмик (R)' : 'Верхний холмик (L)', 'Colliculus superior', {
            labelPos: new THREE.Vector3(1.15 * side, -1.75, -1.55)
          });
          this.pathCurves['colliculus' + side] = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0.72 * side, -1.05, -1.55)
          ]);

          // Претектальная область (рефлекторный центр)
          const pre = new THREE.Mesh(sphereGeo(0.2, 22, 18), this.tissue(0xffd43b, 0.9, { roughness: 0.3 }));
          pre.position.set(0.42 * side, -0.78, -1.15);
          this.addPart('pretectal', pre, side > 0 ? 'Претектальная обл. (R)' : 'Претектальная обл. (L)', 'Area praetectalis', {
            labelPos: new THREE.Vector3(0.95 * side, -0.45, -1.15)
          });

          // Ядро Якубовича-Эдингера-Вестфаля (парасимпатический рефлекторный центр)
          const ew = new THREE.Mesh(sphereGeo(0.16, 20, 16), this.tissue(0x00ff9d, 0.95, { roughness: 0.28 }));
          ew.position.set(0.28 * side, -0.72, -0.92);
          this.addPart('edingerWestphal', ew, side > 0 ? 'Ядро Э-В (R)' : 'Ядро Э-В (L)', 'Nucleus Edinger-Westphal', {
            labelPos: new THREE.Vector3(-1.1 * side, -0.35, -0.92),
            reflex: true
          });
          this.pathCurves['ew' + side] = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0.28 * side, -0.72, -0.92)
          ]);

          // N. oculomotorius (CN III) — обратный путь к сфинктеру зрачка
          const cn3 = this.tube([
            [0.28 * side, -0.72, -0.92], [0.9 * side, -0.6, 0.6], [1.7 * side, -0.35, 2.4], [2.25 * side, 0.1, 3.55]
          ], 0.075, 0x00ff9d, 0.8, null);
          this.pathCurves['cn3' + side] = cn3.curve;
        });
      }

      // Зрительная лучистость (пучок Грациоле): ЛКТ ➔ V1 (шпорная борозда)
      buildRadiations() {
        [1, -1].forEach(side => {
          const rad = this.tube([
            [1.72 * side, -0.52, 0.7], [2.55 * side, -0.15, -1.0], [2.5 * side, 0.15, -2.4], [2.15 * side, 0.35, -3.35]
          ], 0.11, 0xa855f7, 0.85, 'radiation', side > 0 ? 'Лучистость Грациоле (R)' : 'Лучистость Грациоле (L)', 'Radiatio optica (Gratiole)', {
            labelPos: new THREE.Vector3(3.0 * side, 0.75, -1.7)
          });
          this.pathCurves['radiation' + side] = rad.curve;
        });
      }

      // Первичная (V1) и ассоциативные (V2–V5) зоны коры
      buildCortex() {
        [1, -1].forEach(side => {
          // V1 (поле 17, шпорная борозда)
          const v1 = new THREE.Mesh(sphereGeo(0.55, 32, 24), this.tissue(0x00ff9d, 0.8, { roughness: 0.3 }));
          v1.position.set(2.15 * side, 0.35, -3.55);
          v1.scale.set(1.0, 1.25, 0.7);
          this.addPart('v1', v1, side > 0 ? 'V1 (R)' : 'V1 (L)', 'Cortex visualis primarius • Поле 17', {
            labelPos: new THREE.Vector3(2.55 * side, 1.25, -3.75)
          });
          this.pathCurves['v1' + side] = new THREE.CatmullRomCurve3([
            new THREE.Vector3(2.15 * side, 0.35, -3.55)
          ]);

          // Ассоциативные зоны V2–V5 (дорсальный и вентральный потоки)
          const assoc = new THREE.Mesh(sphereGeo(0.36, 28, 22), this.tissue(0x22d3ee, 0.6, { roughness: 0.35 }));
          assoc.position.set(2.3 * side, 1.15, -2.65);
          this.addPart('v2v5', assoc, side > 0 ? 'V2–V5 (R)' : 'V2–V5 (L)', 'Areas associativae (V2–V5)', {
            labelPos: new THREE.Vector3(3.0 * side, 1.85, -2.65)
          });

          // Дорсальный поток («Где?»)
          const dorsal = new THREE.Mesh(sphereGeo(0.3, 24, 20), this.tissue(0x38bdf8, 0.55, { roughness: 0.4 }));
          dorsal.position.set(2.4 * side, 1.7, -1.2);
          this.addPart('dorsal', dorsal, side > 0 ? 'Дорсальный поток (R)' : 'Дорсальный поток (L)', 'Dorsal stream «Где?»', {
            labelPos: new THREE.Vector3(3.15 * side, 2.35, -1.2)
          });

          // Вентральный поток («Что?»)
          const ventral = new THREE.Mesh(sphereGeo(0.3, 24, 20), this.tissue(0xfb7185, 0.55, { roughness: 0.4 }));
          ventral.position.set(2.35 * side, -0.35, -1.85);
          this.addPart('ventral', ventral, side > 0 ? 'Вентральный поток (R)' : 'Вентральный поток (L)', 'Ventral stream «Что?»', {
            labelPos: new THREE.Vector3(3.15 * side, -0.95, -1.85)
          });
        });
      }

      // ===== ГЛУБИННЫЕ СТРУКТУРЫ И ПРОВОДЯЩИЕ ПУТИ (капитальное обновление M5) =====

      // --- Передний этаж: Сетчатка (Retina) — двухслойная вогнутая чаша на задней стенке глаза ---
      buildRetinaBowl() {
        [1, -1].forEach(side => {
          const g = new THREE.Group();
          g.position.set(2.25 * side, 0.15, 3.55);
          g.scale.setScalar(0.55);
          // Задняя стенка глаза: наружный слой (фоторецепторы: палочки + колбочки)
          const outer = new THREE.Mesh(
            sphereGeo(0.72, 28, 20, Math.PI * 0.5, Math.PI, Math.PI * 0.15, Math.PI * 0.7),
            this.tissue(0x2b6cb0, 0.62, { roughness: 0.42 })
          );
          outer.rotation.y = Math.PI;
          outer.userData.key = 'retina';
          outer.userData.label = 'Сетчатка (фоторецепторы)';
          outer.userData.sub = 'Stratum nervosum retinae';
          this.pickables.push(outer);
          this.structures['retina' + (side > 0 ? 'R' : 'L')] = outer;
          g.add(outer);
          // Внутренний слой (ганглиозные клетки с аксонами) — чуть меньший радиус
          const inner = new THREE.Mesh(
            sphereGeo(0.6, 26, 18, Math.PI * 0.5, Math.PI, Math.PI * 0.18, Math.PI * 0.64),
            this.tissue(0xf59e0b, 0.5, { roughness: 0.5 })
          );
          inner.rotation.y = Math.PI;
          g.add(inner);
          // Fovea centralis — вдавление в центре чаша
          const fovea = new THREE.Mesh(sphereGeo(0.12, 16, 12), this.tissue(0x00f0ff, 0.9, { roughness: 0.3 }));
          fovea.position.set(0, 0, -0.62);
          g.add(fovea);
          this.model.add(g);
          this.addLabel(side > 0 ? 'Сетчатка (R)' : 'Сетчатка (L)', new THREE.Vector3(2.25 * side, -0.75, 4.3), 'Retina • двухслойная чаша');
        });
      }

      // --- Разделение волокон хиазмы: носовые (перекрещиваются) и височные (прямые) ---
      buildChiasmFibers() {
        [1, -1].forEach(side => {
          // Височные волокна — НЕ перекрещиваются, остаются на своей стороне (снаружи «X»)
          const temp = this.tube([
            [0.28 * side, -0.14, 2.12], [0.6 * side, -0.1, 1.9], [1.0 * side, -0.32, 1.5], [1.55 * side, -0.45, 1.0]
          ], 0.055, 0xff8a3d, 0.85, null);
          this.pathCurves['temporal' + side] = temp.curve;
          // Носовые волокна — перекрещиваются на противоположную сторону (внутри «X»)
          const nas = this.tube([
            [0.28 * side, -0.24, 2.16], [0.05 * side, -0.3, 1.98], [-0.55 * side, -0.42, 1.5], [-1.55 * side, -0.45, 1.0]
          ], 0.055, 0x00ff9d, 0.85, null);
          this.pathCurves['nasal' + side] = nas.curve;
        });
        // Маркер узла перекрёста
        this.addLabel('Носовые волокна ➔ перекрёст', new THREE.Vector3(0, -0.65, 2.0), 'Fibrae nasales decussantes');
        this.addLabel('Височные волокна ➔ прямые', new THREE.Vector3(0, 0.35, 2.15), 'Fibrae temporales directae');
      }

      // --- Средний этаж: ЛКТ с 6 слоями (1–2 магноцеллюлярные, 3–6 парвоцеллюлярные) ---
      buildLGNLayers() {
        [1, -1].forEach(side => {
          const base = new THREE.Vector3(1.72 * side, -0.52, 0.72);
          const grp = new THREE.Group();
          // 6 слоёв: слои 1–2 (магно, крупные клетки — движение/контраст) красноватые; 3–6 (парво, мелкие — цвет/деталь) голубые
          for (let i = 0; i < 6; i++) {
            const isMagno = i < 2;
            const layer = new THREE.Mesh(
              new THREE.CylinderGeometry(0.4 - i * 0.018, 0.4 - i * 0.018, 0.09, 22),
              this.tissue(isMagno ? 0xf43f5e : 0x22d3ee, isMagno ? 0.82 : 0.72, { roughness: 0.4 })
            );
            layer.rotation.x = Math.PI / 2;
            layer.rotation.z = 0.35 * side;
            layer.position.set(base.x, base.y - 0.28 + i * 0.115, base.z);
            grp.add(layer);
          }
          this.model.add(grp);
          this.addLabel(side > 0 ? 'ЛКТ: 6 слоёв (R)' : 'ЛКТ: 6 слоёв (L)', new THREE.Vector3(1.72 * side, -1.05, 0.9), 'Слои 1–2 магно • 3–6 парво');
        });
      }

      // --- Веерный коридор: петля Мейера (нижние волокна) + верхние волокна ---
      buildRadiationSplit() {
        [1, -1].forEach(side => {
          // Нижние волокна — петля Мейера (вперёд и вниз в височную долю, затем назад) — верхняя половина поля зрения
          const meyer = this.tube([
            [1.72 * side, -0.52, 0.72], [2.15 * side, -1.0, 1.35], [2.55 * side, -1.05, 0.55],
            [2.5 * side, -0.8, -0.9], [2.3 * side, -0.25, -2.2], [2.15 * side, 0.25, -3.3]
          ], 0.095, 0xf59e0b, 0.82, 'radiationMeyer', side > 0 ? 'Петля Мейера (R)' : 'Петля Мейера (L)', 'Loop of Meyer • височная петля ➔ верхнее поле', {
            labelPos: new THREE.Vector3(2.9 * side, -1.35, 1.05)
          });
          this.pathCurves['meyer' + side] = meyer.curve;
          // Верхние волокна — прямо через теменную долю назад — нижняя половина поля зрения
          const sup = this.tube([
            [1.72 * side, -0.52, 0.72], [2.4 * side, 0.15, -0.15], [2.5 * side, 0.65, -1.5],
            [2.3 * side, 0.75, -2.6], [2.15 * side, 0.55, -3.35]
          ], 0.095, 0x38bdf8, 0.82, 'radiationSuperior', side > 0 ? 'Верхние волокна (R)' : 'Верхние волокна (L)', 'Radiatio superior • теменная петля ➔ нижнее поле', {
            labelPos: new THREE.Vector3(3.0 * side, 1.25, -1.4)
          });
          this.pathCurves['radSup' + side] = sup.curve;
        });
      }

      // --- Промежуточный мозг: таламус, гипоталамус, гипофиз, эпиталамус (эпифиз) ---
      buildDiencephalon() {
        [1, -1].forEach(side => {
          // Таламус (зрительный бугор) — парное яйцевидное скопление серого вещества
          const thal = new THREE.Mesh(
            this.relief(sphereGeo(0.56, 128, 96), 0.075, 8.4, side * 3.1 + 0.6, { sulci: 0.5 }),
            this.tissue(0xa855f7, 0.86, { roughness: 0.42, tex: 'fibrous', fiberKind: 'radial' })
          );
          thal.position.set(0.82 * side, -0.12, 1.15);
          thal.scale.set(0.85, 1.05, 1.15);
          this.addPart('thalamus', thal, side > 0 ? 'Таламус (R)' : 'Таламус (L)', 'Thalamus • зрительный бугор', {
            labelPos: new THREE.Vector3(1.35 * side, 0.75, 1.15)
          });
          this.pathCurves['thalamus' + side] = new THREE.CatmullRomCurve3([new THREE.Vector3(0.82 * side, -0.12, 1.15)]);

          // Гипоталамус под таламусом
          const hypo = new THREE.Mesh(
            this.relief(sphereGeo(0.3, 96, 72), 0.06, 12.0, side * 4.4 + 2.0),
            this.tissue(0x22c55e, 0.88, { roughness: 0.44, tex: 'fibrous' })
          );
          hypo.position.set(0.42 * side, -0.92, 1.45);
          hypo.scale.set(1.0, 0.85, 1.1);
          this.addPart('hypothalamus', hypo, side > 0 ? 'Гипоталамус (R)' : 'Гипоталамус (L)', 'Hypothalamus • вегетативный контроль', {
            labelPos: new THREE.Vector3(1.35 * side, -1.15, 1.45)
          });
        });
        // Гипофиз (на ножке, под хиазмой над турецким седлом)
        const stalk = this.tube([[0, -0.85, 1.9], [0, -1.15, 2.0]], 0.06, 0xd6455a, 0.85, null);
        const pit = new THREE.Mesh(sphereGeo(0.26, 24, 18), this.tissue(0xd6455a, 0.9, { roughness: 0.35 }));
        pit.position.set(0, -1.4, 2.05);
        pit.scale.set(1.0, 0.9, 1.0);
        this.addPart('pituitary', pit, 'Гипофиз', 'Hypophysis • на ножке', {
          labelPos: new THREE.Vector3(0, -1.95, 2.05)
        });
        this.pathCurves['pituitary'] = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -1.4, 2.05)]);

        // Эпиталамус: шишковидное тело (эпифиз) — сзади сверху над таламусом
        const pineal = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.42, 20), this.tissue(0xfbbf24, 0.9, { roughness: 0.35 }));
        pineal.position.set(0, 0.6, -0.02);
        pineal.rotation.x = -Math.PI / 2;
        this.addPart('epiphysis', pineal, 'Эпифиз', 'Corpus pineale • мелатонин', {
          labelPos: new THREE.Vector3(0, 1.15, -0.02)
        });
        this.pathCurves['epiphysis'] = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.6, -0.02)]);

        // Эпиталамус (общий ярлык)
        this.addLabel('Эпиталамус', new THREE.Vector3(-1.3, 1.0, -0.25), 'Epithalamus');
      }

      // --- Ствол мозга и мозжечок: продолговатый мозг, мост, мозжечок ---
      buildCerebellumFossa() {
        // Продолговатый мозг (расширение спинного мозга)
        const medulla = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.4, 1.15, 24), this.tissue(0xe07a5f, 0.75, { roughness: 0.5 }));
        medulla.position.set(0, -3.35, -0.5);
        this.addPart('medulla', medulla, 'Продолговатый мозг', 'Medulla oblongata • дыхание/сердце', {
          labelPos: new THREE.Vector3(0.95, -3.55, -0.5)
        });
        this.pathCurves['medulla'] = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -3.35, -0.5)]);

        // Варолиев мост (поперечный валик)
        const pons = new THREE.Mesh(sphereGeo(0.62, 28, 22), this.tissue(0xf76707, 0.72, { roughness: 0.48 }));
        pons.position.set(0, -2.42, -0.42);
        pons.scale.set(1.25, 0.72, 0.95);
        this.addPart('pons', pons, 'Варолиев мост', 'Pons • связь с мозжечком', {
          labelPos: new THREE.Vector3(-1.35, -2.55, -0.42)
        });
        this.pathCurves['pons'] = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -2.42, -0.42)]);

        // Средний мозг: ножки спереди (уже есть ствол) + верхние/нижние холмики сзади
        const pedL = new THREE.Mesh(sphereGeo(0.32, 20, 16), this.tissue(0xc05a78, 0.72, { roughness: 0.48 }));
        pedL.position.set(0.42, -1.55, 0.35);
        pedL.scale.set(1, 1, 1.7);
        this.addPart('midbrainPeduncle', pedL, 'Ножки мозга', 'Crus cerebri • передняя стенка', {
          labelPos: new THREE.Vector3(1.25, -1.55, 0.75)
        });
        // Нижние холмики (слуховые рефлексы)
        [1, -1].forEach(side => {
          const inf = new THREE.Mesh(sphereGeo(0.22, 18, 14), this.tissue(0x8b5cf6, 0.82, { roughness: 0.4 }));
          inf.position.set(0.42 * side, -1.42, -1.7);
          this.addPart('colliculusInferior', inf, side > 0 ? 'Нижний холмик (R)' : 'Нижний холмик (L)', 'Colliculus inferior • слух', {
            labelPos: new THREE.Vector3(1.15 * side, -1.85, -1.85)
          });
        });

        // Мозжечок: два полушария + червь + тонкие параллельные листки (фолии)
        [1, -1].forEach(side => {
          const hemi = new THREE.Mesh(
            this.relief(sphereGeo(0.82, 128, 96), 0.045, 21.0, side * 2.3, { sulci: 0.9 }),
            this.tissue(0x7048e8, 0.85, { roughness: 0.5, tex: 'folia' })
          );
          hemi.position.set(1.15 * side, -2.15, -2.4);
          hemi.scale.set(1.05, 0.82, 0.78);
          this.addPart('cerebellum', hemi, side > 0 ? 'Мозжечок (R)' : 'Мозжечок (L)', 'Cerebellum • координация/тонус', {
            labelPos: new THREE.Vector3(1.95 * side, -2.35, -2.75)
          });
          // Листки мозжечка (фолии) — тонкие параллельные дуги
          for (let i = 0; i < 5; i++) {
            const folia = new THREE.Mesh(new THREE.TorusGeometry(0.68 - i * 0.06, 0.028, 8, 24, Math.PI), this.tissue(0x9b6ef3, 0.5, { roughness: 0.5 }));
            folia.position.set(1.15 * side, -2.05 - i * 0.11, -2.4 + i * 0.05);
            folia.rotation.y = side > 0 ? -0.35 : 0.35;
            this.model.add(folia);
          }
        });
        // Червь мозжечка (vermis)
        const vermis = new THREE.Mesh(
          this.relief(sphereGeo(0.32, 96, 72), 0.025, 24.0, 5.1, { sulci: 0.9 }),
          this.tissue(0x8b5cf6, 0.88, { roughness: 0.5, tex: 'folia' })
        );
        vermis.position.set(0, -2.1, -2.3);
        vermis.scale.set(0.7, 1.0, 0.85);
        this.addPart('vermis', vermis, 'Червь мозжечка', 'Vermis cerebelli', {
          labelPos: new THREE.Vector3(0, -1.55, -2.3)
        });
      }

      // --- Глубинные медиальные структуры: мозолистое тело, лимбическая доля, гиппокамп, миндалина, островок ---
      buildMedialStructures() {
        // Мозолистое тело — толстый дугообразный мост из нервных волокон
        const callosum = new THREE.Mesh(
          this.relief(new THREE.TorusGeometry(1.55, 0.16, 64, 128, Math.PI * 0.92), 0.014, 18.0, 7.7),
          this.tissue(0xfbbf24, 0.88, { roughness: 0.4, tex: 'fibrous' })
        );
        callosum.position.set(0, 1.05, 0.15);
        callosum.rotation.x = Math.PI / 2;
        callosum.rotation.z = Math.PI * 0.04;
        this.addPart('corpusCallosum', callosum, 'Мозолистое тело', 'Corpus callosum • мост полушарий', {
          labelPos: new THREE.Vector3(0, 1.75, 0.15)
        });
        this.pathCurves['corpusCallosum'] = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 1.05, 0.15)]);

        // Лимбическая доля: поясная извилина (внутреннее кольцо вокруг мозолистого тела)
        const cingulate = new THREE.Mesh(new THREE.TorusGeometry(1.85, 0.13, 12, 40, Math.PI * 0.85), this.tissue(0x22c55e, 0.62, { roughness: 0.5 }));
        cingulate.position.set(0, 1.35, 0.1);
        cingulate.rotation.x = Math.PI / 2;
        cingulate.rotation.z = Math.PI * 0.08;
        this.addPart('cingulate', cingulate, 'Поясная извилина', 'Gyrus cinguli • лимбическая доля', {
          labelPos: new THREE.Vector3(0, 2.15, 0.1)
        });
        this.pathCurves['cingulate'] = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 1.35, 0.1)]);

        [1, -1].forEach(side => {
          // Парагиппокампальная извилина с крючком (uncus) — вниз в медиальной височной доле
          const para = this.tube([
            [1.15 * side, -0.35, -0.35], [1.35 * side, -0.75, -0.15], [1.35 * side, -1.05, 0.35], [1.2 * side, -1.15, 0.75]
          ], 0.16, 0x22c55e, 0.72, 'parahippocampal', side > 0 ? 'Парагиппокампальная изв. (R)' : 'Парагиппокампальная изв. (L)', 'Gyrus parahippocampalis • крючок (uncus)', {
            labelPos: new THREE.Vector3(1.85 * side, -1.35, 0.75)
          });
          this.pathCurves['para' + side] = para.curve;

          // Гиппокамп (формирование памяти) — глубоко в медиальной височной доле
          const hippo = new THREE.Mesh(
            this.relief(new THREE.TorusGeometry(0.34, 0.14, 64, 96, Math.PI * 1.2), 0.022, 16.0, side * 6.3 + 2.4),
            this.tissue(0x38bdf8, 0.88, { roughness: 0.44, tex: 'fibrous' })
          );
          hippo.position.set(1.05 * side, -0.72, -0.35);
          hippo.rotation.y = Math.PI / 2;
          hippo.rotation.z = 0.5 * side;
          this.addPart('hippocampus', hippo, side > 0 ? 'Гиппокамп (R)' : 'Гиппокамп (L)', 'Hippocampus • память', {
            labelPos: new THREE.Vector3(1.75 * side, -0.45, -0.75)
          });
          this.pathCurves['hippocampus' + side] = new THREE.CatmullRomCurve3([new THREE.Vector3(1.05 * side, -0.72, -0.35)]);

          // Миндалевидное тело (реакции и эмоции) — спереди гиппокампа
          const amyg = new THREE.Mesh(
            this.relief(sphereGeo(0.26, 96, 72), 0.05, 13.5, side * 5.2 + 1.1),
            this.tissue(0xf43f5e, 0.9, { roughness: 0.4, tex: 'fibrous' })
          );
          amyg.position.set(1.05 * side, -0.82, 0.42);
          this.addPart('amygdala', amyg, side > 0 ? 'Миндалевидное тело (R)' : 'Миндалевидное тело (L)', 'Corpus amygdaloideum • эмоции', {
            labelPos: new THREE.Vector3(1.85 * side, -0.95, 0.55)
          });
          this.pathCurves['amygdala' + side] = new THREE.CatmullRomCurve3([new THREE.Vector3(1.05 * side, -0.82, 0.42)]);

          // Островковая доля (Insula) — скрытый конус в глубине латеральной борозды
          const insula = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.75, 22), this.tissue(0x00f0ff, 0.62, { roughness: 0.45 }));
          insula.position.set(2.28 * side, -0.12, 0.42);
          insula.rotation.z = (side > 0 ? -1 : 1) * Math.PI / 2;
          this.addPart('insula', insula, side > 0 ? 'Островок (R)' : 'Островок (L)', 'Insula • вкус/интероцепция', {
            labelPos: new THREE.Vector3(3.1 * side, -0.55, 0.42)
          });
          this.pathCurves['insula' + side] = new THREE.CatmullRomCurve3([new THREE.Vector3(2.28 * side, -0.12, 0.42)]);
        });
      }

      // --- Плавное выделение выбранной структуры (эмиссивная подсветка) ---
      highlightPick(key) {
        if (!this.model || typeof THREE === 'undefined') return;
        if (this._prevHighlight && this._prevHighlight.material && this._prevHighlight.material.emissive) {
          this._prevHighlight.material.emissive.setHex(this._prevHighlight.userData._baseEmissive || 0x000000);
          this._prevHighlight.material.emissiveIntensity = 1;
        }
        const target = this.structures[key] || (this.pickables.find(o => o.userData.key === key));
        if (target && target.material && target.material.emissive) {
          target.userData._baseEmissive = target.material.emissive.getHex();
          target.material.emissive.setHex(0x00f0ff);
          target.material.emissiveIntensity = 0.85;
          this._prevHighlight = target;
        }
      }
      // ===== ДЕТАЛИЗИРОВАННАЯ КОРА БОЛЬШИХ ПОЛУШАРИЙ (рельеф борозд и извилин) =====
      // Вспомогательная дуга-извилина/борозда по точкам (поверхностный рельеф)
      ridge(points, radius, color, opacity, key, label, sub, opts = {}) {
        // Тоньше и мягче: извилины читаются как рельеф коры, а не как «трубы»;
        // цвета приглушаются до глубоких натуральных тёмных тонов.
        // Точки вблизи поверхности притягиваются к эллипсоидам долей — борозда
        // лежит на коре, а не «протыкает» её прямой палкой.
        const snapped = points.map(p => this.snapToCortex(p));
        return this.tube(snapped, radius * 0.72, muteHex(color), opacity * 0.82, key, label, sub, Object.assign({ radial: 14 }, opts));
      }

      // Привязка точки борозды к ближайшей доле (только если точка уже рядом с поверхностью)
      snapToCortex(p) {
        const lobes = this._lobes;
        if (!lobes || !lobes.length) return p;
        let best = null, bestD = Infinity;
        for (let i = 0; i < lobes.length; i++) {
          const L = lobes[i];
          const cx = L.x * L.s;
          const dx = (p[0] - cx) / L.sx, dy = (p[1] - L.y) / L.sy, dz = (p[2] - L.z) / L.sz;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d < bestD) { bestD = d; best = L; }
        }
        // Глубоко внутри (0.55) не трогаем — это внутренние структуры,
        // а любую точку снаружи или у поверхности сажаем на оболочку.
        if (!best || bestD < 0.55) return p;
        const k = 0.985 / bestD;
        const cx = best.x * best.s;
        return [cx + (p[0] - cx) * k, best.y + (p[1] - best.y) * k, best.z + (p[2] - best.z) * k];
      }

      // --- Три главные «линии разлома» + рельеф 4 долей ---
      buildCortexRelief() {
        [1, -1].forEach(side => {
          const S = side;

          // ПРОДОЛЬНАЯ ЩЕЛЬ — уже образована зазором между полушариями (маркер)
          this.addLabel('Продольная щель', new THREE.Vector3(0, 3.15, 0.2), 'Fissura longitudinalis');

          // ЦЕНТРАЛЬНАЯ (РОЛАНДОВА) БОРОЗДА — отделяет лобную от теменной
          const central = this.ridge([
            [0.55 * S, 2.95, 0.55], [1.35 * S, 2.35, 0.5], [2.1 * S, 1.5, 0.6], [2.75 * S, 0.55, 0.75]
          ], 0.075, 0x1e293b, 0.92, 'centralSulcus', S > 0 ? 'Центральная борозда (R)' : 'Центральная борозда (L)', 'Sulcus centralis (rolandicus)', {
            labelPos: new THREE.Vector3(1.75 * S, 3.05, 0.5)
          });
          this.pathCurves['central' + S] = central.curve;

          // ЛАТЕРАЛЬНАЯ (СИЛЬВИЕВА) БОРОЗДА — отделяет височную от лобной и теменной
          const lateral = this.ridge([
            [1.15 * S, -0.35, 1.95], [1.95 * S, -0.28, 1.15], [2.75 * S, -0.22, 0.15], [2.85 * S, -0.35, -1.15]
          ], 0.085, 0x1e293b, 0.94, 'lateralSulcus', S > 0 ? 'Латеральная борозда (R)' : 'Латеральная борозда (L)', 'Sulcus lateralis (sylvius)', {
            labelPos: new THREE.Vector3(2.2 * S, 0.25, 1.6)
          });
          this.pathCurves['lateral' + S] = lateral.curve;

          // ТЕМЕННО-ЗАТЫЛОЧНАЯ БОРОЗДА — медиальная поверхность, отделяет теменную от затылочной
          this.ridge([
            [0.32 * S, 2.5, -1.85], [0.5 * S, 1.85, -2.15], [0.72 * S, 1.15, -2.45]
          ], 0.07, 0x1e293b, 0.9, 'parietoOccipital', S > 0 ? 'Теменно-затылочная борозда (R)' : 'Теменно-затылочная борозда (L)', 'Sulcus parietooccipitalis', {
            labelPos: new THREE.Vector3(0.35 * S, 2.85, -1.8)
          });

          // ===== А. ЛОБНАЯ ДОЛЯ =====
          // Предцентральная извилина (главная моторная кора) — перед центральной бороздой
          this.ridge([
            [0.6 * S, 2.85, 0.95], [1.4 * S, 2.25, 0.9], [2.15 * S, 1.4, 1.0], [2.7 * S, 0.5, 1.15]
          ], 0.11, 0x4c6ef5, 0.8, 'precentral', S > 0 ? 'Предцентральная извилина (R)' : 'Предцентральная извилина (L)', 'Gyrus precentralis • моторная кора', {
            labelPos: new THREE.Vector3(1.1 * S, 3.05, 1.15)
          });
          // Верхняя и нижняя лобные борозды (делят на верхнюю/среднюю/нижнюю извилины)
          this.ridge([
            [1.1 * S, 2.35, 1.65], [1.9 * S, 1.95, 1.85], [2.5 * S, 1.35, 2.0]
          ], 0.055, 0x1e293b, 0.85, 'frontalSulci', S > 0 ? 'Лобные борозды (R)' : 'Лобные борозды (L)', 'Sulci frontales superior et inferior', {
            labelPos: new THREE.Vector3(1.75 * S, 2.55, 1.75)
          });
          // Верхняя лобная извилина
          this.ridge([[0.7 * S, 3.0, 1.4], [1.5 * S, 2.6, 1.55], [2.1 * S, 2.15, 1.7]], 0.1, 0x6b8cf0, 0.72, 'frontalSup', S > 0 ? 'Верхняя лобная извилина (R)' : 'Верхняя лобная извилина (L)', 'Gyrus frontalis superior', {
            labelPos: new THREE.Vector3(1.15 * S, 3.25, 1.5)
          });
          // Средняя лобная извилина
          this.ridge([[1.25 * S, 2.2, 1.85], [1.95 * S, 1.85, 2.0], [2.5 * S, 1.35, 2.1]], 0.1, 0x5b7ce8, 0.72, 'frontalMid', S > 0 ? 'Средняя лобная извилина (R)' : 'Средняя лобная извилина (L)', 'Gyrus frontalis medius', {
            labelPos: new THREE.Vector3(1.85 * S, 2.15, 2.0)
          });
          // Нижняя лобная извилина (слева — центр Брока)
          const infFront = this.ridge([[1.65 * S, 1.15, 2.2], [2.25 * S, 0.85, 2.15], [2.7 * S, 0.55, 2.0]], 0.1, 0x4c6ef5, 0.78, S < 0 ? 'broca' : 'frontalInf', S > 0 ? 'Нижняя лобная извилина (R)' : 'Нижняя лобная извилина (L)', S < 0 ? 'Gyrus frontalis inferior • центр Брока' : 'Gyrus frontalis inferior', {
            labelPos: new THREE.Vector3(2.25 * S, 1.15, 2.3)
          });
          this.pathCurves['frontalInf' + S] = infFront.curve;

          // Орбитальная (нижняя) поверхность над глазницами
          this.ridge([
            [1.0 * S, -0.55, 2.5], [1.7 * S, -0.72, 2.35], [2.35 * S, -0.85, 2.15]
          ], 0.085, 0x3b5bdb, 0.72, 'orbital', S > 0 ? 'Орбитальная поверхность (R)' : 'Орбитальная поверхность (L)', 'Gyrus rectus + gyri orbitales', {
            labelPos: new THREE.Vector3(1.55 * S, -1.15, 2.55)
          });
          // Обонятельная борозда (тракт) на орбитальной поверхности
          this.ridge([
            [1.05 * S, -0.42, 2.65], [1.7 * S, -0.55, 2.5], [2.3 * S, -0.68, 2.3]
          ], 0.05, 0xfbbf24, 0.82, 'olfactory', S > 0 ? 'Обонятельный тракт (R)' : 'Обонятельный тракт (L)', 'Tractus olfactorius • gyrus rectus', {
            labelPos: new THREE.Vector3(1.35 * S, -0.2, 2.85)
          });

          // ===== Б. ТЕМЕННАЯ ДОЛЯ =====
          // Постцентральная извилина (первичная соматосенсорная кора) — за центральной бороздой
          this.ridge([
            [0.55 * S, 2.9, 0.1], [1.35 * S, 2.3, 0.05], [2.1 * S, 1.45, 0.15], [2.7 * S, 0.55, 0.3]
          ], 0.11, 0x22b8cf, 0.8, 'postcentral', S > 0 ? 'Постцентральная извилина (R)' : 'Постцентральная извилина (L)', 'Gyrus postcentralis • соматосенсорная кора', {
            labelPos: new THREE.Vector3(1.25 * S, 3.05, 0.05)
          });
          // Внутритемённая борозда (делит на верхнюю и нижнюю теменные дольки)
          this.ridge([
            [1.5 * S, 1.85, -0.7], [2.1 * S, 1.55, -1.15], [2.6 * S, 1.15, -1.5]
          ], 0.055, 0x1e293b, 0.88, 'intraparietal', S > 0 ? 'Внутритемённая борозда (R)' : 'Внутритемённая борозда (L)', 'Sulcus intraparietalis', {
            labelPos: new THREE.Vector3(2.0 * S, 2.05, -1.1)
          });
          // Верхняя теменная долька
          this.ridge([[1.15 * S, 2.45, -0.75], [1.85 * S, 2.15, -1.15]], 0.1, 0x22b8cf, 0.7, 'parietalSup', S > 0 ? 'Верхняя теменная долька (R)' : 'Верхняя теменная долька (L)', 'Lobulus parietalis superior • пространство', {
            labelPos: new THREE.Vector3(1.35 * S, 2.75, -0.85)
          });
          // Надкраевая извилина (огибает конец латеральной борозды)
          this.ridge([
            [2.75 * S, 0.75, -0.15], [2.95 * S, 0.35, -0.55], [2.75 * S, 0.15, -0.95]
          ], 0.095, 0x0ea5b7, 0.78, 'supramarginal', S > 0 ? 'Надкраевая извилина (R)' : 'Надкраевая извилина (L)', 'Gyrus supramarginalis', {
            labelPos: new THREE.Vector3(3.15 * S, 0.85, -0.6)
          });
          // Угловая извилина (чтение, счёт, символы)
          this.ridge([
            [2.7 * S, 0.35, -1.15], [2.85 * S, 0.15, -1.6], [2.65 * S, 0.05, -1.95]
          ], 0.095, 0x0ea5b7, 0.78, 'angular', S > 0 ? 'Угловая извилина (R)' : 'Угловая извилина (L)', 'Gyrus angularis • чтение/счёт', {
            labelPos: new THREE.Vector3(3.1 * S, 0.35, -1.65)
          });

          // ===== В. ВИСОЧНАЯ ДОЛЯ =====
          // Верхняя височная извилина
          const supTemp = this.ridge([
            [1.55 * S, -0.55, 1.55], [2.15 * S, -0.62, 0.75], [2.6 * S, -0.68, -0.1]
          ], 0.1, 0xf76707, 0.8, S < 0 ? 'wernicke' : 'temporalSup', S > 0 ? 'Верхняя височная извилина (R)' : 'Верхняя височная извилина (L)', S < 0 ? 'Gyrus temporalis superior • центр Вернике' : 'Gyrus temporalis superior', {
            labelPos: new THREE.Vector3(1.85 * S, -0.35, 1.35)
          });
          this.pathCurves['temporalSup' + S] = supTemp.curve;
          // Средняя височная извилина
          this.ridge([
            [1.5 * S, -1.15, 1.35], [2.1 * S, -1.25, 0.5], [2.55 * S, -1.3, -0.35]
          ], 0.1, 0xe8590c, 0.74, 'temporalMid', S > 0 ? 'Средняя височная извилина (R)' : 'Средняя височная извилина (L)', 'Gyrus temporalis medius', {
            labelPos: new THREE.Vector3(1.75 * S, -1.05, 1.15)
          });
          // Нижняя височная извилина
          this.ridge([
            [1.5 * S, -1.75, 1.15], [2.05 * S, -1.85, 0.3], [2.45 * S, -1.9, -0.5]
          ], 0.1, 0xd9480f, 0.74, 'temporalInf', S > 0 ? 'Нижняя височная извилина (R)' : 'Нижняя височная извилина (L)', 'Gyrus temporalis inferior', {
            labelPos: new THREE.Vector3(1.75 * S, -1.7, 1.0)
          });
          // Верхняя височная борозда
          this.ridge([
            [1.55 * S, -0.88, 1.45], [2.15 * S, -0.95, 0.6], [2.55 * S, -1.0, -0.25]
          ], 0.05, 0x1e293b, 0.85, 'temporalSulci', S > 0 ? 'Височные борозды (R)' : 'Височные борозды (L)', 'Sulci temporales superior et inferior', {
            labelPos: new THREE.Vector3(2.35 * S, -0.75, 0.35)
          });
          // Извилины Гешля (слуховая кора) — в глубине верхней височной
          this.ridge([
            [1.75 * S, -0.42, 0.45], [2.05 * S, -0.35, 0.1], [2.3 * S, -0.32, -0.25]
          ], 0.075, 0xfbbf24, 0.82, 'heschl', S > 0 ? 'Извилины Гешля (R)' : 'Извилины Гешля (L)', 'Gyri transversi (Heschl) • слуховая кора', {
            labelPos: new THREE.Vector3(1.65 * S, -0.15, 0.15)
          });

          // Нижняя (базальная) поверхность височной доли: веретенообразная извилина
          this.ridge([
            [1.35 * S, -2.05, 0.55], [1.9 * S, -2.15, -0.35], [2.2 * S, -2.15, -1.15]
          ], 0.1, 0xfb7185, 0.78, 'fusiform', S > 0 ? 'Веретенообразная извилина (R)' : 'Веретенообразная извилина (L)', 'Gyrus fusiformis • распознавание лиц', {
            labelPos: new THREE.Vector3(1.6 * S, -1.85, -0.85)
          });
          // Затылочно-височная борозда (нижняя поверхность)
          this.ridge([
            [1.25 * S, -1.9, 0.85], [1.75 * S, -1.98, -0.05], [2.05 * S, -1.98, -0.95]
          ], 0.05, 0x1e293b, 0.85, 'occipitoTemporal', S > 0 ? 'Затылочно-височная борозда (R)' : 'Затылочно-височная борозда (L)', 'Sulcus occipitotemporalis', {
            labelPos: new THREE.Vector3(1.15 * S, -1.75, -0.4)
          });
        });
      }

      // --- Затылочная доля: шпорная борозда, клин, язычная извилина, V1 с корковыми колонками ---
      buildOccipitalPole() {
        [1, -1].forEach(side => {
          const S = side;
          // Шпорная (калькариновая) борозда — глубокая горизонтальная на медиальной стенке
          const calc = this.ridge([
            [0.32 * S, 1.05, -2.45], [1.0 * S, 0.85, -3.0], [1.75 * S, 0.72, -3.5], [2.35 * S, 0.65, -3.85]
          ], 0.1, 0x0a0e18, 0.95, 'calcarine', S > 0 ? 'Шпорная борозда (R)' : 'Шпорная борозда (L)', 'Sulcus calcarinus • берега V1', {
            labelPos: new THREE.Vector3(1.55 * S, 1.15, -3.25)
          });
          this.pathCurves['calcarine' + S] = calc.curve;

          // Клин (cuneus) — треугольник над шпорной бороздой (между шпорной и теменно-затылочной)
          this.ridge([
            [0.45 * S, 2.15, -2.15], [1.1 * S, 1.75, -2.75], [1.75 * S, 1.25, -3.35]
          ], 0.11, 0x8b5cf6, 0.72, 'cuneus', S > 0 ? 'Клин (R)' : 'Клин (L)', 'Cuneus • над шпорной бороздой', {
            labelPos: new THREE.Vector3(1.0 * S, 2.25, -2.55)
          });

          // Язычная извилина — ниже шпорной борозды
          this.ridge([
            [0.55 * S, 0.35, -2.55], [1.2 * S, 0.15, -3.1], [1.95 * S, 0.05, -3.55]
          ], 0.11, 0x7048e8, 0.72, 'lingual', S > 0 ? 'Язычная извилина (R)' : 'Язычная извилина (L)', 'Gyrus lingualis • под шпорной бороздой', {
            labelPos: new THREE.Vector3(1.15 * S, -0.15, -2.95)
          });

          // Поперечные и латеральные затылочные борозды (наружная поверхность)
          this.ridge([
            [2.3 * S, 1.85, -3.35], [2.6 * S, 1.35, -3.75], [2.5 * S, 0.8, -4.0]
          ], 0.05, 0x1e293b, 0.85, 'occipitalSulci', S > 0 ? 'Затылочные борозды (R)' : 'Затылочные борозды (L)', 'Sulci occipitales', {
            labelPos: new THREE.Vector3(2.85 * S, 1.65, -3.85)
          });
          // Верхняя/средняя/нижняя затылочные извилины
          this.ridge([[2.0 * S, 2.15, -3.3], [2.5 * S, 1.85, -3.7]], 0.09, 0x9b6ef3, 0.7, 'occipitalGyri', S > 0 ? 'Затылочные извилины (R)' : 'Затылочные извилины (L)', 'Gyri occipitales superiores', {
            labelPos: new THREE.Vector3(2.15 * S, 2.45, -3.55)
          });

          // === V1 (поле 17) — выстилает дно шпорной борозды ===
          const v1 = this.ridge([
            [0.4 * S, 1.0, -2.5], [1.1 * S, 0.82, -3.05], [1.8 * S, 0.7, -3.5], [2.4 * S, 0.62, -3.9]
          ], 0.14, 0x00ff9d, 0.88, 'v1', S > 0 ? 'V1 • шпорная борозда (R)' : 'V1 • шпорная борозда (L)', 'Cortex visualis primarius • Поле 17', {
            labelPos: new THREE.Vector3(1.35 * S, 0.62, -3.05)
          });
          this.pathCurves['v1' + S] = v1.curve;

          // Корковые колонки V1 (вертикальные цилиндры глазодоминантности и ориентации)
          for (let i = 0; i < 7; i++) {
            const t = i / 6;
            const cx = (0.5 + t * 1.85) * S, cy = 1.0 - t * 0.38 + 0.14, cz = -2.55 - t * 1.35;
            const col = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.42, 12), this.tissue(i % 2 ? 0x00f0ff : 0xffd43b, 0.72, { roughness: 0.4 }));
            col.position.set(cx, cy, cz);
            this.model.add(col);
          }
          this.addLabel('Корковые колонки V1', new THREE.Vector3(1.15 * S, 1.45, -3.1), 'Колонки глазодоминантности / ориентации');

          // Ретинотопическая проекция: макула на кончике полюса, периферия глубже вперёд
          const macula = new THREE.Mesh(sphereGeo(0.22, 20, 16), this.tissue(0xf43f5e, 0.9, { roughness: 0.3 }));
          macula.position.set(2.5 * S, 0.62, -3.95);
          this.addPart('retinotopy', macula, S > 0 ? 'Макула V1 (R)' : 'Макула V1 (L)', 'Ретинотопия • макула на полюсе', {
            labelPos: new THREE.Vector3(2.5 * S, 1.05, -4.15)
          });

          // === V2 (поле 18) — полукольцом вокруг V1 ===
          this.ridge([
            [0.4 * S, 1.75, -2.4], [1.1 * S, 1.5, -3.0], [1.8 * S, 1.25, -3.5], [2.4 * S, 1.05, -3.95]
          ], 0.1, 0x22d3ee, 0.72, 'v2', S > 0 ? 'V2 (R)' : 'V2 (L)', 'Поле 18 • стереоскопическая глубина', {
            labelPos: new THREE.Vector3(1.35 * S, 1.85, -2.95)
          });
          // === V3 / V3A — выше и латеральнее (динамическая форма) ===
          this.ridge([
            [1.5 * S, 2.05, -2.6], [2.1 * S, 1.85, -3.1], [2.55 * S, 1.65, -3.55]
          ], 0.1, 0x38bdf8, 0.72, 'v3', S > 0 ? 'V3/V3A (R)' : 'V3/V3A (L)', 'Поля V3, V3A • динамическая форма', {
            labelPos: new THREE.Vector3(2.15 * S, 2.35, -3.15)
          });

          // === V4 — нижняя поверхность (язычная и веретенообразная) — цвет ===
          this.ridge([
            [1.1 * S, 0.15, -3.05], [1.7 * S, -0.15, -3.4], [2.2 * S, -0.35, -3.7]
          ], 0.1, 0xf59e0b, 0.78, 'v4', S > 0 ? 'V4 (R)' : 'V4 (L)', 'Поле V4 • цветовое зрение', {
            labelPos: new THREE.Vector3(1.75 * S, -0.55, -3.55)
          });

          // === V5 / MT — стык затылочной, височной и теменной — скорость движения ===
          const v5 = new THREE.Mesh(sphereGeo(0.28, 22, 18), this.tissue(0xff8a3d, 0.85, { roughness: 0.35 }));
          v5.position.set(2.72 * S, 0.15, -1.85);
          this.addPart('v5mt', v5, S > 0 ? 'V5/MT (R)' : 'V5/MT (L)', 'Поле V5/MT • скорость и направление', {
            labelPos: new THREE.Vector3(3.15 * S, 0.45, -1.85)
          });
          this.pathCurves['v5mt' + S] = new THREE.CatmullRomCurve3([new THREE.Vector3(2.72 * S, 0.15, -1.85)]);
        });
      }

      // --- Два светящихся 3D-потока: вентральный («Что?») и дорсальный («Где/Как?») ---
      buildStreams() {
        [1, -1].forEach(side => {
          const S = side;
          // Вентральный поток («Путь ЧТО») — вперёд и вниз в височную долю
          const ventral = this.tube([
            [2.3 * S, -0.2, -3.6], [2.55 * S, -0.85, -2.2], [2.5 * S, -1.45, -0.6], [2.3 * S, -1.75, 0.9], [2.05 * S, -1.7, 1.7]
          ], 0.12, 0xfb7185, 0.8, 'ventral', S > 0 ? 'Вентральный поток «ЧТО» (R)' : 'Вентральный поток «ЧТО» (L)', 'Ventral stream • распознавание объектов/лиц', {
            labelPos: new THREE.Vector3(2.85 * S, -1.55, 0.4)
          });
          this.pathCurves['ventral' + S] = ventral.curve;
          // Дорсальный поток («Путь ГДЕ/КАК») — вперёд и вверх в теменную долю
          const dorsal = this.tube([
            [2.3 * S, 0.7, -3.5], [2.55 * S, 1.35, -2.2], [2.6 * S, 1.95, -0.9], [2.5 * S, 2.2, 0.4], [2.3 * S, 2.15, 1.2]
          ], 0.12, 0x38bdf8, 0.8, 'dorsal', S > 0 ? 'Дорсальный поток «ГДЕ/КАК» (R)' : 'Дорсальный поток «ГДЕ/КАК» (L)', 'Dorsal stream • пространство и хватание', {
            labelPos: new THREE.Vector3(2.95 * S, 2.15, -0.4)
          });
          this.pathCurves['dorsal' + S] = dorsal.curve;
        });
      }

      // ===== ИНТЕРАКТИВНЫЕ ИНСТРУМЕНТЫ ИССЛЕДОВАНИЯ 3D-МОЗГА =====

      // Ползунок «Прозрачность коры полушарий» (0..0.85); старт 40% — мозг виден в объёме,
      // сквозь полупрозрачную оболочку ярко светятся проводящие пути
      setCortexOpacity(alpha) {
        // Ползунок 0 … 0.85 (0% — кора скрыта, 85% — почти непрозрачная);
        // стартовое значение — 0.35. Корa всегда без записи глубины,
        // поэтому все внутренние структуры просвечивают на 100%.
        const opacity = Math.max(0, Math.min(1, alpha));
        this.cortexAlpha = opacity;
        this.hemiMeshes.forEach(mesh => {
          mesh.traverse(o => {
            if (!o.material) return;
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            mats.forEach(mat => {
              mat.opacity = opacity;
              // при 100% кора становится обычной плотной поверхностью
              mat.depthWrite = opacity >= 0.999;
              mat.transparent = opacity < 0.999;
              mat.needsUpdate = true;
            });
          });
        });
      }

      // Цели для луча: прозрачная кора (alpha < 0.25) больше не перехватывает клик —
      // внутренние тракты, ядра и борозды прокликиваются насквозь.
      rayTargets() {
        const alpha = (this.cortexAlpha === undefined) ? 1.0 : this.cortexAlpha;
        const pickable = this.pickables.filter(o => !o.userData.noPick);
        if (alpha >= 0.25 || !this.hemiMeshes || !this.hemiMeshes.length) return pickable;
        const skip = new Set(this.hemiMeshes);
        return pickable.filter(o => !skip.has(o));
      }

      // Режим «только кора»: подкорковые структуры скрываются
      setSoloCortex(on) {
        this.soloCortex = !!on;
        this.pickables.forEach(obj => {
          const isHemi = this.hemiMeshes.indexOf(obj) >= 0;
          if (!isHemi) obj.visible = !this.soloCortex;
        });
        this.setCortexOpacity(1.0);
        return this.soloCortex;
      }

      // ===== РАЗБОРКА ВСЕГО МОЗГА В ГОРИЗОНТАЛЬНУЮ ПОЛОСУ =====
      // Каждой структуре назначается отдел (7 систем). Отделы измеряются по
      // реальным bbox и раскладываются слева направо с зазором — без наложений.
      explodeGroupOf(key) {
        const k = String(key || '');
        if (k === 'eye' || k === 'retina' || k === 'opticNerve') return 'eyes';
        if (k === 'chiasma' || k === 'opticTract') return 'chiasm';
        if (/^(thalamus|lgn|hypothalamus|pituitary|epiphysis|pretectal|edingerWestphal)$/.test(k)) return 'diencephalon';
        if (/^(brainstem|midbrain|midbrainPeduncle|pons|medulla|colliculi|colliculusInferior)$/.test(k)) return 'stem';
        if (k === 'cerebellum' || k === 'vermis') return 'cerebellum';
        if (/^(corpusCallosum|cingulate|parahippocampal|hippocampus|amygdala|insula)$/.test(k)) return 'limbic';
        return 'cortex';
      }

      buildExplodePlan() {
        if (!this.model) return;
        this.model.updateMatrixWorld(true);
        const order = ['eyes', 'chiasm', 'diencephalon', 'stem', 'cerebellum', 'limbic', 'cortex'];
        const groups = new Map();
        order.forEach(g => groups.set(g, { box: new THREE.Box3(), items: [] }));
        this.pickables.forEach((mesh) => {
          const key = mesh.userData && mesh.userData.key;
          if (!key) return;
          mesh.userData._homeX = mesh.position.x;
          mesh.userData._baseX = mesh.position.x;
          mesh.userData._baseY = mesh.position.y;
          const rec = groups.get(this.explodeGroupOf(key));
          const b = new THREE.Box3().setFromObject(mesh);
          if (!b.isEmpty()) rec.box.union(b);
          else rec.box.expandByPoint(mesh.position);
          rec.items.push(mesh);
        });
        const gap = 0.3;
        const size = new THREE.Vector3();
        let total = 0;
        order.forEach((g) => {
          const rec = groups.get(g);
          rec.box.getSize(size);
          rec.w = Math.max(1.0, size.x);
          total += rec.w + gap;
        });
        let cursor = -total / 2;
        const lanes = [];
        order.forEach((g) => {
          const rec = groups.get(g);
          const cx = (rec.box.min.x + rec.box.max.x) / 2;
          const target = cursor + rec.w / 2;
          const shift = target - cx;
          cursor += rec.w + gap;
          rec.items.forEach((m) => { m.userData._explodeShift = shift; });
          lanes.push({ key: g, shift, x: target, w: rec.w });
        });
        this._explodeLanes = lanes;
        this._explodeSpan = total;
        this.ensureLaneLabels();
      }

      // Подписи отделов над горизонтальной полосой (только в режиме разборки)
      ensureLaneLabels() {
        if (this._laneBox || !this.labelsBox || !this.labelsBox.parentElement) return;
        const host = this.labelsBox.parentElement;
        const box = document.createElement('div');
        box.className = 'brain3d-lane-labels';
        host.appendChild(box);
        const names = {
          eyes: 'Глаза и зрительные нервы', chiasm: 'Хиазма и тракты',
          diencephalon: 'Промежуточный мозг', stem: 'Ствол мозга',
          cerebellum: 'Мозжечок', limbic: 'Лимбическая система', cortex: 'Кора полушарий'
        };
        this._laneEls = [];
        (this._explodeLanes || []).forEach((lane) => {
          const el = document.createElement('div');
          el.className = 'brain3d-lane-label';
          el.textContent = names[lane.key] || lane.key;
          box.appendChild(el);
          this._laneEls.push({ el, lane });
        });
        this._laneBox = box;
      }

      updateLaneLabels() {
        if (!this._laneBox || !this._laneEls || !this.camera3) return;
        const on = this.explodeT > 0.2;
        this._laneBox.classList.toggle('visible', on);
        if (!on) return;
        const W = this.canvas.clientWidth || 900;
        const H = this.canvas.clientHeight || 620;
        const v = this._laneV || (this._laneV = new THREE.Vector3());
        this._laneEls.forEach(({ el, lane }) => {
          v.set(lane.x, 2.15, 0.6);
          this.model.localToWorld(v);
          v.project(this.camera3);
          const x = (v.x * 0.5 + 0.5) * W;
          const y = (-v.y * 0.5 + 0.5) * H;
          el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, 0)`;
        });
      }

      toggleExplodeAll() {
        this.explodeTarget = this.explodeTarget > 0.5 ? 0 : 1;
        const on = this.explodeTarget > 0.5;
        if (this.controls) {
          if (on) {
            const spanW = (this._explodeSpan || 16) * (this.model ? this.model.scale.x : 1);
            const aspect = this.camera3 && this.camera3.aspect ? this.camera3.aspect : 1.7;
            const fit = (spanW * 0.64) / (Math.tan((42 * Math.PI / 180) / 2) * aspect);
            // Строгий предел зума внутри комнаты: 11.5 единицы от центра
            this.controls.maxRadius = 11.5;
            this.controls.targetRadius = Math.max(7.2, Math.min(11.5, fit));
            this.controls.targetTheta = Math.PI / 2; // фронтально к горизонтальной полосе
            this.controls.targetPhi = 1.15;
          } else {
            this.controls.maxRadius = 11.5;
            this.controls.targetRadius = 7.5;
            this.controls.targetTheta = this.controls._homeTheta;
            this.controls.targetPhi = this.controls._homePhi;
          }
          if (this._homeTarget) this.controls.target.copy(this._homeTarget);
        }
        if (this.labelsBox) this.labelsBox.classList.toggle('exploded', on);
        return on;
      }

      applyExplodeState(dt) {
        if (!this._explodeLanes || !this.pickables.length) return;
        const dir = Math.sign(this.explodeTarget - this.explodeT);
        if (dir !== 0) {
          this.explodeT = Math.max(0, Math.min(1, this.explodeT + dir * (dt || 1 / 60) / 0.85));
        }
        const t = this.explodeT;
        const e = t <= 0 ? 0 : t >= 1 ? 1 : (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
        this.explodeE = e;
        // При e = 0 не трогаем X, иначе перетирается раздвиг полушарий
        if (e <= 0.0001) { this._explodeApplied = false; return; }
        this._explodeApplied = true;
        this.pickables.forEach((mesh) => {
          const hx = mesh.userData._homeX;
          if (hx === undefined) return;
          mesh.position.x = hx + (mesh.userData._explodeShift || 0) * e;
        });
      }

      // Плавное применение анимаций разреза/раздвига (каждый кадр из update)
      applyAnimatedState(dt) {
        if (!this.model) return;
        const k = 1 - Math.exp(-3.4 * Math.min(dt || 1 / 60, 0.1));
        this.latT += ((this.lateralSpread ? 1 : 0) - this.latT) * k;
        if (this.latT < 0.0015) this.latT = 0;

        // Височные извилины плавно опускаются при раздвиге латеральной борозды
        const spreadKeys = { temporalSup: 1, temporalMid: 1, temporalInf: 1, temporalSulci: 1, wernicke: 1, fusiform: 1, occipitoTemporal: 1, heschl: 1 };
        this.pickables.forEach(mesh => {
          if (!spreadKeys[mesh.userData.key] || !mesh.position) return;
          if (mesh.userData._baseY === undefined) mesh.userData._baseY = mesh.position.y;
          mesh.position.y = mesh.userData._baseY - 0.9 * this.latT;
        });
      }

      // Раздвинуть латеральную борозду — заглянуть внутрь на островковую долю
      toggleLateralSpread() {
        this.lateralSpread = !this.lateralSpread;
        return this.lateralSpread;
      }

      // Возврат целой модели (плавная анимация назад)
      restoreWhole() {
        this.lateralSpread = false;
      }
      // ---------- СЦЕНАРИИ ФИЗИОЛОГИИ ----------
      spawnImpulse(curve, opts = {}) {
        if (!curve || typeof THREE === 'undefined') return;
        // Пул светящихся частиц со шлейфом: объекты переиспользуются, один draw call
        if (!this.impulsePool && this.model) {
          this.impulsePool = new ImpulsePool(this.model, { max: 24, trailLen: 10, size: 0.34 });
        }
        if (this.impulsePool) this.impulsePool.spawn(curve, opts);
      }

      clearImpulses() {
        this.impulses.forEach(im => {
          this.model.remove(im.mesh);
          if (im.mesh.geometry) im.mesh.geometry.dispose();
          if (im.mesh.material) im.mesh.material.dispose();
        });
        this.impulses = [];
        // Пул: деактивируем слоты (буферы остаются — объекты переиспользуются)
        if (this.impulsePool && this.impulsePool.slots) {
          this.impulsePool.slots.forEach(s => { s.active = false; });
        }
      }

      runScenario(name, side) {
        this.clearImpulses();
        this.scene = name;
        this.stimSide = side || 'left';
        // Без загруженного 3D-движка сценарии физически не запускаются — выходим тихо
        if (typeof THREE === 'undefined' || !this.model) return;
        if (name === 'impulse') this.scenarioImpulse(this.stimSide);
        else if (name === 'pupil') this.scenarioPupil(this.stimSide);
        else if (name === 'orient') this.scenarioOrient(this.stimSide);
      }

      // Режим 1: импульс от полей зрения перекрещивается в хиазме ➔ контрлатеральная V1
      scenarioImpulse(side) {
        // Левое поле зрения ➔ правое полушарие V1 (контралатерально); правое ➔ левое
        const target = side === 'left' ? 1 : -1;
        const s = target; // целевое полушарие
        const color = side === 'left' ? 0x00f0ff : 0xfbbf24;
        // Цепь от каждого глаза: глаз ➔ хиазма ➔ тракт ➔ ЛКТ ➔ лучистость ➔ V1
        [1, -1].forEach(eyeSide => {
          const ex = 2.25 * eyeSide;
          const chain = [
            [ex, 0.15, 3.35], [ex * 0.5, -0.15, 2.5], [0.2 * eyeSide, -0.25, 2.1],
            [0.9 * s, -0.4, 1.5], [1.72 * s, -0.52, 0.72],
            [2.55 * s, -0.15, -1.0], [2.4 * s, 0.15, -2.4], [2.15 * s, 0.35, -3.5]
          ];
          const curve = new THREE.CatmullRomCurve3(chain.map(p => new THREE.Vector3(p[0], p[1], p[2])));
          this.spawnImpulse(curve, { color, speed: 0.32 });
          this.spawnImpulse(curve, { color, speed: 0.32 });
        });
      }

      // Режим 2: дуга зрачкового рефлекса (прямой + содружественный миоз)
      scenarioPupil(side) {
        const s = side === 'left' ? -1 : 1;
        // Импульс: глаз ➔ претектальная область (средний мозг)
        [1, -1].forEach(eyeSide => {
          const ex = 2.25 * eyeSide;
          const toPretectal = new THREE.CatmullRomCurve3([
            new THREE.Vector3(ex, 0.15, 3.35),
            new THREE.Vector3(ex * 0.5, -0.15, 2.4),
            new THREE.Vector3(0.3 * s, -0.4, 1.4),
            new THREE.Vector3(0.42 * s, -0.78, -1.15)
          ]);
          if (eyeSide === s) this.spawnImpulse(toPretectal, { color: 0xffd43b, speed: 0.42 });
        });
        // Претектальная область ➔ оба ядра Эдингера-Вестфаля (билатерально)
        [1, -1].forEach(ewSide => {
          const toEW = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0.42 * s, -0.78, -1.15),
            new THREE.Vector3(0.35 * ewSide, -0.75, -1.02),
            new THREE.Vector3(0.28 * ewSide, -0.72, -0.92)
          ]);
          this.spawnImpulse(toEW, { color: 0x00ff9d, speed: 0.55, size: 0.16 });
          // Ядро Э-В ➔ обратно по N. oculomotorius к сфинктеру зрачка
          const cn3 = this.pathCurves['cn3' + ewSide];
          if (cn3) this.spawnImpulse(cn3, { color: 0x00ff9d, speed: 0.34, size: 0.15 });
        });
        // Миоз обоих зрачков (прямой + содружественный)
        this.pupilAnim = 1;
      }

      // Режим 3: ориентировочный рефлекс (верхние холмики ➔ поворот глазных яблок)
      scenarioOrient(side) {
        const s = side === 'left' ? -1 : 1;
        // Импульс в верхние холмики четверохолмия (билатерально)
        [1, -1].forEach(colSide => {
          [1, -1].forEach(eyeSide => {
            const ex = 2.25 * eyeSide;
            const toCol = new THREE.CatmullRomCurve3([
              new THREE.Vector3(ex, 0.15, 3.35),
              new THREE.Vector3(ex * 0.5, -0.15, 2.4),
              new THREE.Vector3(0.4, -0.55, 0.6),
              new THREE.Vector3(0.72 * colSide, -1.05, -1.55)
            ]);
            if (colSide === s) this.spawnImpulse(toCol, { color: 0xf43f5e, speed: 0.4 });
          });
        });
        // Содружественный поворот обоих глазных яблок к стимулу
        this.eyeTargetY = s * 0.5;
      }

      // ---------- УПРАВЛЕНИЕ: эталонный контроллер 1:1 (OrbitControls1to1) ----------
      resetCamera() {
        if (this.controls) {
          this.controls.reset();
          // Цель орбиты — строго центр мозга: зум/вращение никогда не смещают кадр
          if (this._homeTarget) this.controls.target.copy(this._homeTarget);
          this.controls.autoSpin = this.autoSpin;
          this.controls.apply(this.camera3);
        }
        this.theta = 0.62; this.phi = 1.12;
        this.radius = 7.5; this.targetRadius = 7.5;
      }

      // Кадр камеры: лерпа 0.22/кадр, инерция 0.88 после отпускания (1:1 по руке)
      updateCamera(dt, immediate) {
        if (!this.camera3 || !this.controls) return;
        if (immediate) {
          this.controls.theta = this.controls.targetTheta;
          this.controls.phi = this.controls.targetPhi;
          this.controls.radius = this.controls.targetRadius;
        }
        this.controls.update(dt);
        this.controls.apply(this.camera3);
        // Зеркала для LOD подписей и обратной совместимости
        this.theta = this.controls.theta;
        this.phi = this.controls.phi;
        this.radius = this.controls.radius;
        this.targetRadius = this.controls.targetRadius;
      }

      initControls() {
        if (this._controlsInit) return;
        this._controlsInit = true;
        const c = this.canvas;
        if (!this.controls) {
          // Эталонное управление 1:1: строгая орбита вокруг центра мозга (0, 0, 0)
          this.controls = new OrbitControls1to1(c, this.model, {
            minRadius: 4.8, maxRadius: 11.5, radius: 7.5,
            theta: 0.55, phi: 1.15, fov: 42, autoSpin: this.autoSpin, owner: this,
            zoomPan: false, panLimit: 0, panEnabled: false
          });
          this.controls.target.set(0, 0, 0);
        }

        // Клик по структуре ➔ 3D-изоляция детали (raycaster)
        const click = (clientX, clientY) => {
          if (this.controls.moved() > 8 || !this.onPick || !this.camera3) return;
          const rect = this.canvas.getBoundingClientRect();
          const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
          const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
          const ray = new THREE.Raycaster();
          ray.setFromCamera({ x: nx, y: ny }, this.camera3);
          const hits = ray.intersectObjects(this.rayTargets(), true);
          if (hits.length) {
            let obj = hits[0].object;
            while (obj && !obj.userData.key) obj = obj.parent;
            if (obj && obj.userData.key) this.onPick(obj.userData.key);
          }
        };
        c.addEventListener('click', e => click(e.clientX, e.clientY));

        // Hover-подсветка и всплывающее название по 3D-хитбоксу (без нажатия).
        // Троттлинг 16 мс (~60 Гц) — рендер держит 120 FPS.
        this._hoverKey = null;
        this._hoverMesh = null;
        this._hoverBase = null;
        this._hoverT = 0;
        c.addEventListener('pointermove', (e) => {
          // На тач-экране hover-подписи не нужны: чистый 3D-мозг до тапа
          if (isMobilePerf()) return;
          const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
          if (now - this._hoverT < 16) return;
          this._hoverT = now;
          this.hoverPick(e.clientX, e.clientY);
        });
        c.addEventListener('pointerleave', () => this.clearHover());
      }

      // Луч по курсору ➔ подсветка меша и тултип с русским и латинским названием
      hoverPick(clientX, clientY) {
        if (!this.camera3) return;
        const rect = this.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
        // Матрицы камеры могут быть ещё не обновлены до первого рендера
        if (this.camera3.updateMatrixWorld) this.camera3.updateMatrixWorld();
        const ray = this._hoverRay || (this._hoverRay = new THREE.Raycaster());
        ray.setFromCamera({ x: nx, y: ny }, this.camera3);
        const hits = ray.intersectObjects(this.rayTargets(), true);
        let key = null, mesh = null;
        if (hits.length) {
          let obj = hits[0].object;
          while (obj && !obj.userData.key) obj = obj.parent;
          if (obj && obj.userData.key) { key = obj.userData.key; mesh = hits[0].object; }
        }
        if (key !== this._hoverKey) {
          this.restoreHover();
          this._hoverKey = key;
          this._hoverMesh = mesh;
          if (mesh && mesh.material) {
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            this._hoverBase = mats.map(m => (m && m.emissiveIntensity !== undefined) ? m.emissiveIntensity : 0);
            mats.forEach(m => { if (m && m.emissiveIntensity !== undefined) m.emissiveIntensity = 0.48; });
          }
          this.canvas.style.cursor = key ? 'pointer' : 'grab';
        }
        if (key) this.showHoverTooltip(key, clientX, clientY);
        else this.hideHoverTooltip();
      }

      restoreHover() {
        const mesh = this._hoverMesh;
        if (mesh && mesh.material) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m, i) => {
            if (m && m.emissiveIntensity !== undefined) {
              m.emissiveIntensity = (this._hoverBase && this._hoverBase[i] !== undefined) ? this._hoverBase[i] : 0.14;
            }
          });
        }
        this._hoverMesh = null;
        this._hoverBase = null;
      }

      clearHover() {
        this.restoreHover();
        this._hoverKey = null;
        if (this.canvas && this.canvas.style) this.canvas.style.cursor = 'grab';
        this.hideHoverTooltip();
      }

      showHoverTooltip(key, x, y) {
        const tt = document.getElementById('anatomy-tooltip');
        if (!tt) return;
        const obj = this.structures[key] || this.pickables.find(o => o.userData && o.userData.key === key);
        const label = (obj && obj.userData && obj.userData.label) || key;
        const sub = (obj && obj.userData && obj.userData.sub) || '';
        const tEl = document.getElementById('tooltip-title');
        const lEl = document.getElementById('tooltip-latin');
        const nEl = document.getElementById('tooltip-note');
        if (tEl) tEl.textContent = label;
        if (lEl) lEl.textContent = sub || 'Structura anatomica';
        if (nEl) nEl.textContent = 'Клик — 3D-инспектор структуры';
        const left = Math.max(150, Math.min((window.innerWidth || 1200) - 150, x));
        tt.style.left = left + 'px';
        tt.style.top = Math.max(70, y) + 'px';
        tt.classList.add('visible');
      }

      hideHoverTooltip() {
        const tt = document.getElementById('anatomy-tooltip');
        if (tt) tt.classList.remove('visible');
      }

      update(dt) {
        if (!this.ready || !this.renderer || !this.scene3D) return;
        if (this.controls) this.controls.autoSpin = this.autoSpin;
        this.applyAnimatedState(dt);
        this.applyExplodeState(dt);
        this.updateCamera(dt, false);
        this.updateLaneLabels();

        // Импульсы: пул светящихся частиц со шлейфом (переиспользование объектов)
        if (this.impulsePool) this.impulsePool.update(dt);

        // Миоз зрачков (зрачковый рефлекс): сужение и обратное расширение
        if (this.pupilAnim > 0) {
          this.pupilAnim = Math.max(0, this.pupilAnim - dt * 0.5);
          const phase = 1 - this.pupilAnim; // 0..1
          const constrict = phase < 0.5 ? phase / 0.5 : (1 - phase) / 0.5; // 0→1→0
          this.eyes.forEach(g => {
            if (g.userData.pupil) {
              const k = 1 - 0.5 * constrict;
              g.userData.pupil.scale.set(k, k, 1);
            }
            if (g.userData.iris) {
              const k = 1 - 0.18 * constrict;
              g.userData.iris.scale.set(k, k, 1);
            }
          });
        }

        // Ориентировочный рефлекс: плавный поворот глазных яблок к стимулу
        this.eyes.forEach(g => {
          const cur = g.rotation.y || 0;
          g.rotation.y = cur + (this.eyeTargetY * (g.userData.side || 1) * 0.6 - cur) * Math.min(1, dt * 3.2);
        });

        // Умные подписи: выноски, расталкивание боксов, LOD-зум и скрытие обратной стороны
        this.updateLabels(dt);

        this.renderer.render(this.scene3D, this.camera3);
      }

      // Анатомический рельеф: 4-октавное вихревое поле (fBm) + гребни извилин
      // и глубокие вырезки борозд. Смещение строго вдоль нормалей + пересчёт нормалей.
      relief(geo, amp, freq, seed, opts = {}) {
        const pos = geo.attributes.position;
        const v = new THREE.Vector3(), n = new THREE.Vector3();
        const sulci = opts.sulci !== undefined ? opts.sulci : 0.6;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i);
          n.copy(v).normalize();
          let f = 0, a = 1, fr = freq, norm = 0;
          for (let o = 0; o < 4; o++) {
            f += a * Math.sin(v.x * fr + seed + Math.cos(v.y * fr * 0.71 + seed * 1.31)) *
                     Math.cos(v.z * fr * 0.93 - seed * 0.77 + Math.sin(v.y * fr * 0.53));
            norm += a;
            a *= 0.5;
            fr *= 2.03;
          }
          f /= Math.max(0.001, norm);
          // §4: никакой грубой вершинной деформации — только мягкая крупная волна.
          // Извилины и борозды рисует процедурная карта нормалей, а не силуэт.
          const band = Math.sin(f * 4.1 + seed * 2.1);
          const ridge = Math.pow(1 - Math.abs(band), 2.0);
          const A = Math.min(amp, 0.018);
          const disp = A * (0.72 * f + 0.28 * (ridge - 0.5) * sulci);
          v.addScaledVector(n, disp);
          pos.setXYZ(i, v.x, v.y, v.z);
        }
        pos.needsUpdate = true;
        geo.computeVertexNormals();
        return geo;
      }

      // Свечение проводящих путей сквозь полупрозрачную кору
      glowPathways() {
        const rx = /optic|chiasma|tract|radiation|meyer|ventral|dorsal|retinotopy|lgn|colliculi|pretectal|edingerWestphal|cn3|retina|corpusCallosum|cingulate|hippocampus|v1|v2|v3|v4|v5mt/;
        Object.keys(this.structures).forEach(key => {
          const mesh = this.structures[key];
          if (!mesh || !mesh.material || !mesh.material.emissive || !rx.test(key)) return;
          mesh.material.emissive = new THREE.Color(mesh.material.color.getHex());
          mesh.material.emissiveIntensity = 0.05;
        });
      }

      // ---------- SMART LABEL DECLUTTERING ----------
      // По умолчанию — только 8–10 крупных зон сценария; остальное — маркеры с проявлением
      // подписи при наведении или при зуме (LOD). Метки расталкиваются (2D bbox-repulsion),
      // а на обратной стороне модели скрываются (dot нормали с вектором камеры).
      updateLabels(dt) {
        if (!this.labels || !this.labels.length || !this.camera3) return;
        dt = Math.min(dt || 1 / 60, 0.1);
        const W = this.canvas.clientWidth || 900;
        const H = this.canvas.clientHeight || 620;
        const camPos = this.camera3.position;
        const center = this.model ? this.model.position : new THREE.Vector3();
        const lodAll = this.controls ? this.controls.radius < 6.4 : true;
        const primarySet = this.primaryByScene[this.scene] || this.primaryByScene.impulse;
        // Ключевые структуры подписаны сразу: на телефоне наведения нет вообще
        let autoBudget = W < 720 ? 5 : 8;

        // 1) Проекция в экранные координаты + отсечение невидимой стороны
        this.labels.forEach(L => {
          // Переиспользуемые временные векторы — без аллокаций в кадре
          const v = this._lv || (this._lv = new THREE.Vector3());
          v.copy(L.pos);
          if (this.model) this.model.localToWorld(v);
          const normal = (this._ln || (this._ln = new THREE.Vector3())).copy(v).sub(center);
          const toCam = (this._lc || (this._lc = new THREE.Vector3())).copy(camPos).sub(v);
          L._dist = v.distanceTo(camPos);
          const facing = normal.lengthSq() < 1e-4 || normal.dot(toCam) > 0;
          const p = v.project(this.camera3);
          L.ax = (p.x * 0.5 + 0.5) * W;
          L.ay = (-p.y * 0.5 + 0.5) * H;
          L._depth = p.z;
          L.occl = facing && p.z < 1 && L.ax > -140 && L.ax < W + 140 && L.ay > -100 && L.ay < H + 100;
          // Подпись структуры под курсором + постоянные подписи ключевых структур сцены
          const isHovered = this.hoverLabel === L;
          const isAuto = !isHovered && L.occl && autoBudget > 0 && primarySet.indexOf(L.key) >= 0;
          if (isAuto) autoBudget--;
          L._primary = isHovered;
          L._auto = isAuto;
          L.want = L.occl && (isHovered || isAuto);
        });

        // 2) Дедупликация ключей (L/R): среди одинаковых побеждает ближайший к камере
        const best = new Map();
        this.labels.forEach(L => {
          if (!L.want) return;
          const cur = best.get(L.key);
          if (!cur || L._depth < cur._depth) best.set(L.key, L);
        });
        const shown = [];
        best.forEach(L => shown.push(L));
        // Ограничение плотности: не более 12 подписей одновременно — сцена не «тяжёлая»
        shown.sort((a, b) => ((b._primary ? 1 : 0) - (a._primary ? 1 : 0)) || (a._depth - b._depth));
        if (shown.length > 12) shown.length = 12;

        // 3) Желаемые позиции + расталкивание 2D-боксов (bounded repulsion)
        shown.forEach(L => {
          if (!L.w) { L.w = L.el.offsetWidth || 96; L.h = L.el.offsetHeight || 18; }
          if (!L._init) { L.sx = L.ax + 52; L.sy = L.ay - 28; L._init = true; }
          L.tx = L.ax + 52;
          L.ty = L.ay - 28;
        });
        for (let it = 0; it < 14; it++) {
          for (let i = 0; i < shown.length; i++) {
            for (let j = i + 1; j < shown.length; j++) {
              const A = shown[i], B = shown[j];
              const dx = B.tx - A.tx, dy = B.ty - A.ty;
              const minX = (A.w + B.w) / 2 + 10, minY = (A.h + B.h) / 2 + 8;
              if (Math.abs(dx) < minX && Math.abs(dy) < minY) {
                const px = minX - Math.abs(dx), py = minY - Math.abs(dy);
                const sx = dx >= 0 ? 1 : -1, sy = dy >= 0 ? 1 : -1;
                if (px * 0.85 < py) { A.tx -= sx * px * 0.62; B.tx += sx * px * 0.62; }
                else { A.ty -= sy * py * 0.62; B.ty += sy * py * 0.62; }
              }
            }
          }
        }
        // Минимальный вертикальный шаг 26px между соседними выносками
        const byY = shown.slice().sort((a, b) => a.ty - b.ty);
        for (let i = 1; i < byY.length; i++) {
          if (byY[i].ty - byY[i - 1].ty < 26) byY[i].ty = byY[i - 1].ty + 26;
        }
        shown.forEach(L => {
          L.tx = Math.max(L.w / 2 + 6, Math.min(W - L.w / 2 - 6, L.tx));
          L.ty = Math.max(16, Math.min(H - 30, L.ty));
        });

        // Плавное затухание меток, уходящих на задний план (дальние мягко тускнеют)
        let dMin = Infinity, dMax = -Infinity;
        shown.forEach(L => {
          if (L._dist < dMin) dMin = L._dist;
          if (L._dist > dMax) dMax = L._dist;
        });
        const dRange = Math.max(1e-3, dMax - dMin);
        shown.forEach(L => { L.dimT = 1 - 0.4 * ((L._dist - dMin) / dRange); });

        // 4) Плавное проявление текста, маркеров и выносок
        const inShown = new Set(shown);
        this.labels.forEach(L => {
          const target = inShown.has(L) ? 1 : 0;
          L.a += (target - L.a) * (1 - Math.exp(-(target > L.a ? 9 : 6) * dt));
          if (L.a < 0.012) L.a = 0;
          if (L.dim === undefined) L.dim = 1;
          L.dim += ((L.dimT !== undefined ? L.dimT : 1) - L.dim) * (1 - Math.exp(-5 * dt));
          const x = inShown.has(L) ? L.tx : L.ax + 52;
          const y = inShown.has(L) ? L.ty : L.ay - 28;
          L.sx += (x - L.sx) * (1 - Math.exp(-14 * dt));
          L.sy += (y - L.sy) * (1 - Math.exp(-14 * dt));
          L.el.style.opacity = (L.a * L.dim).toFixed(3);
          L.el.style.transform = `translate(${(L.sx - L.w / 2).toFixed(1)}px, ${(L.sy - L.h / 2).toFixed(1)}px)`;
          // Маркер-точка структуры
          const hot = this.hoverLabel === L;
          L.dot.classList.toggle('hot', hot);
          // Точки-маркеры не засоряют кадр: видны только у наведённой структуры,
          // название при этом показывает #anatomy-tooltip рядом с курсором.
          L.dot.style.opacity = (L.occl && hot) ? '1' : '0';
          L.dot.style.pointerEvents = (L.occl && hot) ? 'auto' : 'none';
          L.dot.style.transform = `translate(${(L.ax - 5).toFixed(1)}px, ${(L.ay - 5).toFixed(1)}px)`;
          // Выноска (leader line) от маркера к краю подписи
          if (L.a > 0.02 && L.occl) {
            const ex = L.sx + (L.ax >= L.sx ? L.w / 2 + 2 : -L.w / 2 - 2);
            L.line.setAttribute('x1', L.ax.toFixed(1));
            L.line.setAttribute('y1', L.ay.toFixed(1));
            L.line.setAttribute('x2', ex.toFixed(1));
            L.line.setAttribute('y2', L.sy.toFixed(1));
            L.line.setAttribute('opacity', (L.a * L.dim * 0.55).toFixed(2));
            L.line.style.display = '';
          } else {
            L.line.style.display = 'none';
          }
        });
      }

      resize() {
        if (!this.renderer || !this.camera3) return;
        const W = this.canvas.clientWidth || 900;
        const H = this.canvas.clientHeight || 620;
        if (W === this._lastW && H === this._lastH) return;
        this._lastW = W; this._lastH = H;
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobilePerf() ? 1.5 : 1.75));
        this.renderer.setSize(W, H, false);
        this.camera3.aspect = (W > 0 && H > 0) ? (W / H) : 1.45;
        this.camera3.updateProjectionMatrix();
      }

      // Полное освобождение WebGL-ресурсов при уходе с M5. Общие кэши
      // BioTextures/ResourceCache не трогаем — их используют другие сцены.
      dispose() {
        if (this.controls) { this.controls.destroy(); this.controls = null; }
        if (this.scene3D) {
          this.scene3D.traverse((o) => {
            if (o.geometry) o.geometry.dispose();
            if (o.material) {
              const mats = Array.isArray(o.material) ? o.material : [o.material];
              mats.forEach(m => { if (m) m.dispose(); });
            }
          });
          const bg = this.scene3D.background;
          if (bg && bg.isTexture) bg.dispose();
          this.scene3D.clear();
        }
        if (this.renderer) { this.renderer.dispose(); this.renderer = null; }
        this.scene3D = null;
        this.model = null;
        this.room = null;
        this.structures = {};
        this.pathCurves = {};
        this.impulses = [];
        this.pickables = [];
        this.hemiMeshes = [];
        this.eyes = [];
        this.labels = [];
        this.ready = false;
        if (this.labelsBox) this.labelsBox.innerHTML = '';
        if (this.leaderSvg) this.leaderSvg.innerHTML = '';
      }
    }

    // --- 7d. M5: МОДУЛЬ «3D МОЗГ & РЕФЛЕКСЫ» ---
    class BrainModule extends BaseVisualModule {
      constructor(state) {
        super(state);
        this.viewer = null;
        this.scene = 'impulse';
        this.autoSpin = true;
        this.time = 0;
      }

      onEnter() {
        const stage = document.getElementById('brain3d-stage');
        if (stage) stage.classList.add('active');
        const tb = document.getElementById('module5-toolbar');
        if (tb) tb.classList.remove('hidden');
        if (!this.viewer) this.initViewer();
        if (this.viewer) {
          this.viewer.scene = this.scene;
          this.viewer.autoSpin = this.autoSpin;
          this.viewer.resize();
          // Слайдер всегда показывает актуальную прозрачность коры (по умолчанию 38%)
          const alphaPct = Math.round((this.viewer.cortexAlpha !== undefined ? this.viewer.cortexAlpha : 0.38) * 100);
          const sl = document.getElementById('slider-m5-cortex');
          if (sl) sl.value = String(alphaPct);
          const lb = document.getElementById('label-m5-cortex');
          if (lb) lb.textContent = `Прозрачность коры ${alphaPct}%`;
        }
        this.syncToolbar();
      }

      onExit() {
        const stage = document.getElementById('brain3d-stage');
        if (stage) stage.classList.remove('active');
        const tb = document.getElementById('module5-toolbar');
        if (tb) tb.classList.add('hidden');
        // Освобождаем GPU-память сцены; при повторном входе build() создаст её заново.
        if (this.viewer) { this.viewer.dispose(); this.viewer = null; }
      }

      initViewer() {
        const canvas = document.getElementById('brain3d-canvas');
        const labels = document.getElementById('brain3d-labels');
        if (!canvas) return;
        this.viewer = new Brain3DViewer(canvas, labels);
        const ok = this.viewer.build();
        if (!ok) {
          const hint = document.getElementById('brain3d-hint');
          if (hint) hint.innerHTML = '<span>⚠️ Не удалось загрузить 3D-движок (Three.js CDN). Проверьте подключение к сети.</span>';
          return;
        }
        this.viewer.initControls();
        this.viewer.onPick = (key) => {
          const map = {
            // Клик по глазному яблоку — весь 3D-глаз в сборе, а не стенка сетчатки
            eye: 'eyeball_full', lobe_frontal: 'brainFrontal', lobe_parietal: 'brainParietal',
            lobe_temporal: 'brainTemporal', lobe_occipital: 'brainOccipital',
            brainstem: 'brainstem', midbrain: 'midbrain', midbrainPeduncle: 'midbrain',
            opticNerve: 'opticNerve', chiasma: 'chiasma', opticTract: 'opticTract',
            lgn: 'lgn', colliculi: 'colliculi', colliculusInferior: 'colliculusInferior',
            pretectal: 'pretectal', edingerWestphal: 'edingerWestphal',
            radiation: 'radiation', radiationMeyer: 'radiationMeyer', radiationSuperior: 'radiationSuperior',
            v1: 'v1', v2v5: 'v2v5', dorsal: 'dorsal', ventral: 'ventral',
            retina: 'retina', thalamus: 'thalamus', hypothalamus: 'hypothalamus',
            pituitary: 'pituitary', epiphysis: 'epiphysis', medulla: 'medulla', pons: 'pons',
            cerebellum: 'cerebellum', vermis: 'vermis', corpusCallosum: 'corpusCallosum',
            cingulate: 'cingulate', parahippocampal: 'parahippocampal',
            hippocampus: 'hippocampus', amygdala: 'amygdala', insula: 'insula',
            centralSulcus: 'centralSulcus', lateralSulcus: 'lateralSulcus', parietoOccipital: 'parietoOccipital',
            precentral: 'precentral', postcentral: 'postcentral',
            frontalSup: 'frontalSup', frontalMid: 'frontalMid', frontalInf: 'frontalInf', broca: 'broca',
            frontalSulci: 'frontalSulci', orbital: 'orbital', olfactory: 'olfactory',
            intraparietal: 'intraparietal', parietalSup: 'parietalSup', supramarginal: 'supramarginal', angular: 'angular',
            temporalSup: 'temporalSup', temporalMid: 'temporalMid', temporalInf: 'temporalInf',
            temporalSulci: 'temporalSulci', wernicke: 'wernicke', heschl: 'heschl',
            fusiform: 'fusiform', occipitoTemporal: 'occipitoTemporal',
            calcarine: 'calcarine', cuneus: 'cuneus', lingual: 'lingual',
            occipitalSulci: 'occipitalSulci', occipitalGyri: 'occipitalGyri', retinotopy: 'retinotopy',
            v2: 'v2', v3: 'v3', v4: 'v4', v5mt: 'v5mt'
          };
          if (typeof app !== 'undefined' && app) {
            if (this.viewer.highlightPick) this.viewer.highlightPick(key);
            app.openIsolation(map[key] || key);
          }
        };
      }

      // Переключение сценариев
      setScene(name) {
        this.scene = name;
        if (this.viewer) {
          this.viewer.scene = name;
          this.viewer.runScenario(name, this.viewer.stimSide || 'left');
        }
        this.syncToolbar();
      }

      // Запуск стимула в выбранном поле зрения
      triggerStimulus(side) {
        if (!this.viewer) return;
        this.viewer.runScenario(this.scene, side);
        const flash = document.getElementById('reflex-flash');
        if (flash) {
          const rect = (document.getElementById('brain3d-canvas') || {}).getBoundingClientRect
            ? document.getElementById('brain3d-canvas').getBoundingClientRect()
            : { width: 800, height: 500, left: 0, top: 0 };
          flash.style.left = (side === 'left' ? rect.width * 0.24 : rect.width * 0.76) + 'px';
          flash.style.top = rect.height * 0.42 + 'px';
          flash.classList.remove('on');
          void flash.offsetWidth;
          flash.classList.add('on');
        }
        const status = document.getElementById('text-m5-state');
        if (status) {
          const sideName = side === 'left' ? 'ЛЕВОЕ' : 'ПРАВОЕ';
          const target = side === 'left' ? 'ПРАВОЕ полушарие V1' : 'ЛЕВОЕ полушарие V1';
          status.textContent = this.scene === 'impulse'
            ? `Стимул: ${sideName} поле ➔ ${target}`
            : this.scene === 'pupil'
              ? `Вспышка (${sideName}) ➔ претектальная область ➔ ядра Э-В ➔ миоз обоих зрачков`
              : `Стимул (${sideName}) ➔ верхние холмики ➔ поворот глаз к стимулу`;
        }
      }

      toggleAutoSpin() {
        this.autoSpin = !this.autoSpin;
        if (this.viewer) this.viewer.autoSpin = this.autoSpin;
        this.syncToolbar();
      }

      resetCamera() {
        if (this.viewer) this.viewer.resetCamera();
      }

      syncToolbar() {
        const set = (id, on) => {
          const el = document.getElementById(id);
          if (el) el.classList.toggle('active', !!on);
        };
        set('btn-m5-scene-impulse', this.scene === 'impulse');
        set('btn-m5-scene-pupil', this.scene === 'pupil');
        set('btn-m5-scene-orient', this.scene === 'orient');
        set('btn-m5-autospin', this.autoSpin);
      }

      update(dt) {
        this.time += dt;
        if (this.viewer) {
          this.viewer.scene = this.scene;
          this.viewer.resize();
          this.viewer.update(dt);
        }
      }

      render(ctx, camera) {
        // Сцена рисуется собственным 3D-канвасом; 2D-слой остаётся пустым
      }

      // Слои Focus & Fade Engine для M5 (по анатомическим структурам)
      getLayers() {
        return ['hemispheres', 'brainstem', 'eyes', 'pathways', 'subcortical', 'radiations', 'cortex', 'diencephalon', 'cerebellum', 'medial', 'sulci', 'visualAreas'];
      }
      getFocusLayer(organKey) {
        const map = {
          brainFrontal: 'hemispheres', brainParietal: 'hemispheres',
          brainTemporal: 'hemispheres', brainOccipital: 'hemispheres',
          brainstem: 'brainstem', midbrain: 'brainstem', midbrainPeduncle: 'brainstem',
          medulla: 'brainstem', pons: 'brainstem',
          eye: 'eyes', retina: 'eyes',
          opticNerve: 'pathways', chiasma: 'pathways', opticTract: 'pathways',
          lgn: 'subcortical', colliculi: 'subcortical', colliculusInferior: 'subcortical',
          pretectal: 'subcortical', edingerWestphal: 'subcortical',
          radiation: 'radiations', radiationMeyer: 'radiations', radiationSuperior: 'radiations',
          v1: 'cortex', v2v5: 'cortex', dorsal: 'cortex', ventral: 'cortex',
          thalamus: 'diencephalon', hypothalamus: 'diencephalon', pituitary: 'diencephalon', epiphysis: 'diencephalon',
          cerebellum: 'cerebellum', vermis: 'cerebellum',
          corpusCallosum: 'medial', cingulate: 'medial', parahippocampal: 'medial',
          hippocampus: 'medial', amygdala: 'medial', insula: 'medial',
          centralSulcus: 'sulci', lateralSulcus: 'sulci', parietoOccipital: 'sulci',
          frontalSulci: 'sulci', temporalSulci: 'sulci', intraparietal: 'sulci',
          occipitalSulci: 'sulci', calcarine: 'sulci', occipitoTemporal: 'sulci',
          precentral: 'hemispheres', postcentral: 'hemispheres',
          frontalSup: 'hemispheres', frontalMid: 'hemispheres', frontalInf: 'hemispheres', broca: 'hemispheres',
          orbital: 'hemispheres', olfactory: 'hemispheres',
          parietalSup: 'hemispheres', supramarginal: 'hemispheres', angular: 'hemispheres',
          temporalSup: 'hemispheres', temporalMid: 'hemispheres', temporalInf: 'hemispheres',
          wernicke: 'hemispheres', heschl: 'hemispheres', fusiform: 'hemispheres',
          cuneus: 'hemispheres', lingual: 'hemispheres', occipitalGyri: 'hemispheres',
          v2: 'visualAreas', v3: 'visualAreas', v4: 'visualAreas', v5mt: 'visualAreas', retinotopy: 'visualAreas'
        };
        return map[organKey] || null;
      }
      getFocusCenter(key) {
        const map = {
          hemispheres: { x: 0, y: 0 }, brainstem: { x: 0, y: -1.5 }, eyes: { x: 0, y: 0 },
          pathways: { x: 0, y: 0 }, subcortical: { x: 0, y: -0.6 }, radiations: { x: 2.2, y: 0 }, cortex: { x: 2.2, y: 0.5 },
          diencephalon: { x: 0.6, y: -0.3 }, cerebellum: { x: 0, y: -2.2 }, medial: { x: 0, y: 0.6 },
          sulci: { x: 1.6, y: 1.4 }, visualAreas: { x: 2.2, y: -1.6 }
        };
        return map[key] || { x: 0, y: 0 };
      }

      getTheoryContent() {
        return `
          <p><strong>Модуль 5 (M5) — 3D Мозг & Зрительный анализатор.</strong> Объёмная модель центрального отдела зрительного анализатора от переднего полюса к затылку: сетчатка и глазницы, зрительные нервы, хиазма (с разделением носовых перекрещивающихся и височных прямых волокон), тракты, ЛКТ (6 слоёв), верхние холмики, веер лучистости Грациоле (петля Мейера + верхние волокна) и зрительная кора V1–V5.</p>
          <p><strong>Глубинные этажи сцены:</strong></p>
          <ul>
            <li><strong>Передний этаж:</strong> сетчатка (двухслойная чаша: палочки/колбочки + ганглиозные клетки), зрительные нервы (CN II), хиазма над турецким седлом.</li>
            <li><strong>Средний этаж:</strong> зрительные тракты, ЛКТ (слои 1–2 магноцеллюлярные ➔ движение/контраст, 3–6 парвоцеллюлярные ➔ цвет/деталь), верхние и нижние холмики.</li>
            <li><strong>Веерный коридор:</strong> лучистость Грациоле с петлёй Мейера (верхнее поле зрения) и верхними волокнами (нижнее поле зрения).</li>
            <li><strong>Ствол и мозжечок:</strong> продолговатый мозг, варолиев мост, ножки среднего мозга, мозжечок (полушария + червь + листки).</li>
            <li><strong>Промежуточный мозг:</strong> таламус, гипоталамус, гипофиз на ножке, эпиталамус с эпифизом.</li>
            <li><strong>Медиальные структуры:</strong> мозолистое тело, лимбическая доля (поясная и парагиппокампальная извилины с крючком), гиппокамп, миндалевидное тело, островковая доля.</li>
          </ul>
          <p><strong>Три физиологических сценария:</strong> проведение импульса в контрлатеральное V1, дуга зрачкового рефлекса (прямой + содружественный миоз), ориентировочный рефлекс (поворот глаз к стимулу).</p>
          <p><strong>Управление:</strong> вращение 360° мышью/пальцем, зум с защитой от проваливания, клик по любой структуре ➔ перетаскиваемая карточка с полным физиологическим описанием и плавным выделением.</p>
        `;
      }
    }

    // --- 7d2. 3D-ИЗОЛЯЦИЯ АНАТОМИЧЕСКОЙ ДЕТАЛИ (ISOLATION VIEW) ---
    // Мгновенный переход от клика по структуре к её 3D-модели: студийный
    // свет, процедурная тканевая текстура, сагиттальный разрез и вертикальная
    // раскладка по частям (Exploded Vertical View).

    const ISO_LAYER_SETS = {
      // Роговица: 6 гистологических слоёв (снаружи внутрь)
      cornea: [
        { name: 'Передний эпителий', sub: 'Epithelium anterius', color: 0xa9dff2, desc: 'Многослойный плоский неороговевающий: защита, регенерация, окончания CN V₁' },
        { name: 'Боуменова мембрана', sub: 'Lamina limitans anterior', color: 0x8acfe8, desc: 'Бесклеточный плотный коллаген, не регенерирует' },
        { name: 'Строма', sub: 'Substantia propria', color: 0x6bbcd9, desc: '~90% толщины: упорядоченные пластины коллагена и кератоциты' },
        { name: 'Слой Дюа', sub: 'Lamina Dua', color: 0x54a8c8, desc: 'Тонкий прочный бесклеточный коллагеновый слой, биомеханика' },
        { name: 'Десцеметова мембрана', sub: 'Lamina limitans posterior', color: 0x4093b5, desc: 'Эластичная базальная мембрана, устойчива к ферментам' },
        { name: 'Эндотелий', sub: 'Endothelium camerae anterioris', color: 0x2e7d9d, desc: 'Один слой шестиугольных клеток: Na⁺/K⁺-АТФаза откачивает воду' }
      ],
      // Склера: 3 слоя
      sclera: [
        { name: 'Эписклера', sub: 'Lamina episcleralis', color: 0xe8eef6, desc: 'Рыхлая соединительная ткань с сетью сосудов' },
        { name: 'Собственно склера', sub: 'Substantia propria sclerae', color: 0xd2dae6, desc: 'Пучки коллагена и эластина, крепление 6 мышц, lamina cribrosa' },
        { name: 'Бурая пластинка', sub: 'Lamina fusca sclerae', color: 0xa9b3c6, desc: 'Меланоциты на границе с сосудистой оболочкой' }
      ],
      // Хрусталик: 4 слоя
      lens: [
        { name: 'Эластичная капсула', sub: 'Capsula lentis', color: 0xf9edc9, desc: 'Наружная базальная мембрана, задаёт форму и упругость' },
        { name: 'Однослойный эпителий', sub: 'Epithelium lentis', color: 0xf0d9a4, desc: 'Под передней капсулой: делится всю жизнь, даёт новые волокна' },
        { name: 'Кора (cortex)', sub: 'Cortex lentis', color: 0xe6c483, desc: 'Молодые эластичные волокна из кристаллинов' },
        { name: 'Плотное ядро', sub: 'Nucleus lentis', color: 0xcfa25a, desc: 'С возрастом уплотняется — пресбиопия' }
      ],
      // Радужка: 5 слоёв спереди назад
      iris: [
        { name: 'Передний пограничный слой', sub: 'Facies anterior iridis', color: 0x6fd3e6, desc: 'Фибробласты и меланоциты — определяют цвет глаз' },
        { name: 'Строма радужки', sub: 'Stroma iridis', color: 0x4db4cc, desc: 'Рыхлая ткань с сосудами и пигментными клетками' },
        { name: 'Мышечный слой', sub: 'M. sphincter et dilatator pupillae', color: 0x2f93ad, glow: 0.12, desc: 'Сфинктер (CN III, миоз) и дилататор (симпатика, мидриаз)' },
        { name: 'Передний пигментный эпителий', sub: 'Epithelium pigmentosum anterius', color: 0x1f6e85, desc: 'Светонепроницаемый барьер' },
        { name: 'Задний пигментный эпителий', sub: 'Epithelium pigmentosum posterius', color: 0x144e60, desc: 'Светоизоляция: свет не проходит мимо зрачка' }
      ],
      // Цилиарное тело: 4 слоя
      ciliary: [
        { name: 'Супрацилиарная пластинка', sub: 'Lamina supraciliaris', color: 0xc9a98c, desc: 'Переходная зона к склере' },
        { name: 'Цилиарная мышца', sub: 'M. ciliaris', color: 0xd98f6b, glow: 0.1, desc: 'Меридиональные, радиальные и циркулярные волокна' },
        { name: 'Сосудистый слой', sub: 'Processus ciliares (~70)', color: 0xb4644a, desc: 'Отростки, оплетённые капиллярами' },
        { name: 'Цилиарный эпителий', sub: 'Epithelium ciliare biseriatum', color: 0x8a4433, desc: 'Пигментный + беспигментный: секреция водянистой влаги' }
      ],
      // Хориоидея: 5 слоёв снаружи внутрь
      choroid: [
        { name: 'Супрахориоидальное пространство', sub: 'Lamina suprachoroidea', color: 0x8b5e52, desc: 'Пигментные клетки между склерой и хориоидеей' },
        { name: 'Слой крупных сосудов', sub: 'Lamina vasculosa (Haller)', color: 0xa4483c, desc: 'Преимущественно вены' },
        { name: 'Слой средних сосудов', sub: 'Lamina choroidocapillaris (Sattler)', color: 0xbf5847, desc: 'Артериолы и венулы' },
        { name: 'Хориокапиллярный слой', sub: 'Lamina choriocapillaris', color: 0xd9705a, glow: 0.1, desc: 'Широкие капилляры: питание наружных слоёв сетчатки' },
        { name: 'Мембрана Бруха', sub: 'Lamina elastica (Bruch)', color: 0x7a3a30, desc: 'Пятислойная базальная пластинка, фильтр обмена с РПЭ' }
      ],
      // Сетчатка: 10 слоёв снаружи внутрь
      retina: [
        { name: 'Пигментный эпителий (РПЭ)', sub: 'Stratum pigmentosum', color: 0x5c3226, desc: 'Меланин, фагоцитоз дисков, цикл витамина А' },
        { name: 'Палочки и колбочки', sub: 'Stratum photosensorium', color: 0xf4a261, glow: 0.18, desc: '~120 млн палочек и 6–7 млн колбочек' },
        { name: 'Наружная пограничная мембрана', sub: 'Limitans externa', color: 0xe8c39a, desc: 'Контакты клеток Мюллера: опора и барьер' },
        { name: 'Наружный ядерный слой', sub: 'Nucleus externus', color: 0xd9a06f, desc: 'Тела и ядра фоторецепторов' },
        { name: 'Наружный плексиформный слой', sub: 'Plexus externus', color: 0xefa97a, desc: 'Синапсы с биполярными и горизонтальными клетками' },
        { name: 'Внутренний ядерный слой', sub: 'Nucleus internus', color: 0xc98a63, desc: 'Биполярные, горизонтальные, амакриновые, Мюллер' },
        { name: 'Внутренний плексиформный слой', sub: 'Plexus internus', color: 0xe9b58c, desc: 'Фильтрация движения и перепадов освещённости' },
        { name: 'Ганглиозные клетки', sub: 'Stratum ganglionare', color: 0xd9b07a, desc: 'Потенциалы действия «всё или ничего»' },
        { name: 'Слой нервных волокон', sub: 'Stratum neurofibrarum', color: 0xf5d9a8, glow: 0.12, desc: 'Безмиелиновые аксоны к диску зрительного нерва' },
        { name: 'Внутренняя пограничная мембрана', sub: 'Limitans interna', color: 0xfdf3dc, desc: 'Базальная мембрана ножек Мюллера' }
      ],
      // Камеры глаза и угол передней камеры
      chambers: [
        { name: 'Передняя камера', sub: 'Camera anterior bulbi', color: 0x9fd8ee, desc: 'Между роговицей и радужкой: водянистая влага, 0.25 мкл' },
        { name: 'Задняя камера', sub: 'Camera posterior bulbi', color: 0x7fc4de, desc: 'Щель между радужкой и хрусталиком со связками' },
        { name: 'Угол передней камеры', sub: 'Angulus iridocornealis', color: 0x5fb3d6, glow: 0.14, desc: 'Трабекулярная сеть и шлеммов канал: отток влаги' }
      ],
      // Стекловидное тело
      vitreous: [
        { name: 'Гиалоидная мембрана', sub: 'Membrana hyaloidea', color: 0xcfe8f5, desc: 'Уплотнённая наружная оболочка' },
        { name: 'Кортикальный слой', sub: 'Cortex vitreus', color: 0xb9dcef, desc: 'Периферические коллагеновые волокна' },
        { name: 'Центральный гель', sub: 'Nucleus vitreus', color: 0xa8d0e8, desc: '99% воды, гиалуроновая кислота' }
      ],
      eyewall: [
        { name: 'Склера', sub: 'Sclera', color: 0xdde3ec },
        { name: 'Сосудистая оболочка', sub: 'Choroidea', color: 0xc05a48 },
        { name: 'Пигментный эпителий', sub: 'RPE', color: 0x8a3b2e },
        { name: 'Фоторецепторы', sub: 'Bacula et Coni', color: 0xf4a261, glow: 0.18 },
        { name: 'Биполярные и ганглиозные слои', sub: 'Stratum neuronorum', color: 0xf2d3a8 }
      ],
      // Целое глазное яблоко в сборе — 6 анатомических компонентов для разборки
      eyeball_full: [
        { name: 'Роговица', sub: 'Cornea', color: 0x9fd8ee, glow: 0.06 },
        { name: 'Радужка (сфинктер и дилататор)', sub: 'Iris', color: 0x5c768d, glow: 0.08 },
        { name: 'Хрусталик на связках Цинна', sub: 'Lens + Zinn', color: 0xf7e9c0, glow: 0.08 },
        { name: 'Стекловидное тело', sub: 'Corpus vitreum', color: 0xcfe8f5 },
        { name: 'Сетчатка (макула и диск)', sub: 'Retina', color: 0xd96b43, glow: 0.1 },
        { name: 'Склера и зрительный нерв', sub: 'Sclera + N. opticus', color: 0xf4f1ea }
      ],
      photoreceptor: [
        { name: 'Наружный сегмент (диски)', sub: 'Segmentum externum', color: 0xf4a261, glow: 0.2 },
        { name: 'Внутренний сегмент', sub: 'Segmentum internum', color: 0xe76f51 },
        { name: 'Ядро и синапс', sub: 'Nucleus + Synapsis', color: 0xbd4f3c }
      ],
      nerve: [
        { name: 'Твёрдая мозговая оболочка', sub: 'Vagina duralis', color: 0xe8d9b0 },
        { name: 'Паутинная оболочка', sub: 'Vagina arachnoidea', color: 0xd6c296 },
        { name: 'Мягкая оболочка', sub: 'Vagina pialis', color: 0xc4ab7c },
        { name: 'Пучки аксонов', sub: 'Fasciculi axonum', color: 0xf5c542, glow: 0.2 }
      ],
      lgn: [
        { name: 'Слой 1 (магно)', sub: 'Stratum magnocellulare', color: 0x00f0ff, glow: 0.16 },
        { name: 'Слой 2 (магно)', sub: 'Stratum magnocellulare', color: 0x00c2d8, glow: 0.16 },
        { name: 'Слой 3 (парво)', sub: 'Stratum parvocellulare', color: 0x8b5cf6 },
        { name: 'Слой 4 (парво)', sub: 'Stratum parvocellulare', color: 0x7c3aed },
        { name: 'Слой 5 (парво)', sub: 'Stratum parvocellulare', color: 0x6d28d9 },
        { name: 'Слой 6 (парво)', sub: 'Stratum parvocellulare', color: 0x5b21b6 }
      ],
      cerebellum: [
        { name: 'Кора мозжечка (фолии)', sub: 'Cortex cerebelli', color: 0x8b5cf6 },
        { name: 'Белое вещество (тракты)', sub: 'Arbor vitae', color: 0xd8c9ff, glow: 0.14 },
        { name: 'Зубчатое ядро', sub: 'Nucleus dentatus', color: 0xfbbf24, glow: 0.2 }
      ],
      brainstem: [
        { name: 'Покрышка и холмики', sub: 'Tectum mesencephali', color: 0xe0759a },
        { name: 'Проводящие тракты', sub: 'Tractus descendentes', color: 0xf5c542, glow: 0.18 },
        { name: 'Глубинные ядра', sub: 'Nuclei profundi', color: 0x00c2d8, glow: 0.2 }
      ],
      thalamus: [
        { name: 'Капсула таламуса', sub: 'Capsula thalami', color: 0xa855f7 },
        { name: 'Медуллярная пластинка', sub: 'Lamina medullaris', color: 0xc084fc },
        { name: 'Ядра таламуса', sub: 'Nuclei thalami', color: 0x7c3aed, glow: 0.18 }
      ],
      hippocampus: [
        { name: 'Аммонов рог (CA1–CA4)', sub: 'Cornu ammonis', color: 0xfb7185 },
        { name: 'Зубчатая извилина', sub: 'Gyrus dentatus', color: 0xfda4af },
        { name: 'Альвеус (тракты)', sub: 'Alveus hippocampi', color: 0xfbbf24, glow: 0.16 }
      ],
      callosum: [
        { name: 'Волокна мозолистого тела', sub: 'Tractus callosi', color: 0xfbbf24, glow: 0.18 },
        { name: 'Кора поясной извилины', sub: 'Gyrus cinguli', color: 0x22b8cf },
        { name: 'Прозрачная перегородка', sub: 'Septum pellucidum', color: 0xa855f7 }
      ],
      chiasm: [
        { name: 'Носовые перекрещивающиеся волокна', sub: 'Fibrae nasales', color: 0x00ff9d, glow: 0.22 },
        { name: 'Височные прямые волокна', sub: 'Fibrae temporales', color: 0x00c2d8, glow: 0.22 },
        { name: 'Пиальная оболочка', sub: 'Vagina pialis', color: 0x9fb2cc }
      ],
      cortex: [
        { name: 'Кора (6 слоёв)', sub: 'Cortex cerebri', color: 0x4c6ef5 },
        { name: 'Проводящие тракты белого вещества', sub: 'Medulla alba', color: 0xf5c542, glow: 0.18 },
        { name: 'Глубинные ядра', sub: 'Nuclei profundi', color: 0x00c2d8, glow: 0.2 }
      ]
    };

    // Семейство геометрии для карточки (по ключу физиологии)
    function isoSpecFor(key) {
      const K = String(key || '');
      if (K === 'cornea') return { family: 'cornea', layers: ISO_LAYER_SETS.cornea };
      if (K === 'lens') return { family: 'lens', layers: ISO_LAYER_SETS.lens };
      if (K === 'iris') return { family: 'iris', layers: ISO_LAYER_SETS.iris };
      if (K === 'ciliary') return { family: 'ciliary', layers: ISO_LAYER_SETS.ciliary };
      if (K === 'sclera') return { family: 'sclera', layers: ISO_LAYER_SETS.sclera };
      if (K === 'choroid') return { family: 'choroid', layers: ISO_LAYER_SETS.choroid };
      if (K === 'retina') return { family: 'retina', layers: ISO_LAYER_SETS.retina };
      if (K === 'vitreous') return { family: 'vitreous', layers: ISO_LAYER_SETS.vitreous };
      if (['chambers', 'angle', 'anteriorChamber', 'aqueous'].includes(K)) return { family: 'chambers', layers: ISO_LAYER_SETS.chambers };
      if (K === 'eye' || K === 'eyeball' || K === 'eyeball_full') return { family: 'eyeball_full', layers: ISO_LAYER_SETS.eyeball_full };
      if (K === 'eyes') return { family: 'eyewall', layers: ISO_LAYER_SETS.eyewall };
      if (['rhodopsin', 'transducin', 'pde6', 'cng', 'synapse', 'photoreceptor', 'rod', 'cone'].includes(K)) return { family: 'photoreceptor', layers: ISO_LAYER_SETS.photoreceptor };
      if (K === 'chiasma') return { family: 'chiasm', layers: ISO_LAYER_SETS.chiasm };
      if (K === 'lgn') return { family: 'lgn', layers: ISO_LAYER_SETS.lgn };
      if (['cerebellum', 'vermis'].includes(K)) return { family: 'cerebellum', layers: ISO_LAYER_SETS.cerebellum };
      if (['brainstem', 'midbrain', 'medulla', 'pons', 'colliculi', 'colliculusInferior', 'pretectal', 'edingerWestphal'].includes(K)) return { family: 'brainstem', layers: ISO_LAYER_SETS.brainstem };
      if (['thalamus', 'hypothalamus', 'pituitary', 'epiphysis', 'amygdala', 'insula'].includes(K)) return { family: 'thalamus', layers: ISO_LAYER_SETS.thalamus };
      if (['hippocampus', 'parahippocampal'].includes(K)) return { family: 'hippocampus', layers: ISO_LAYER_SETS.hippocampus };
      if (['corpusCallosum', 'cingulate'].includes(K)) return { family: 'callosum', layers: ISO_LAYER_SETS.callosum };
      if (/nerve|tract|radiation|olfactory/i.test(K)) return { family: 'nerve', layers: ISO_LAYER_SETS.nerve };
      return { family: 'cortex', layers: ISO_LAYER_SETS.cortex };
    }

    class IsolationViewer3D {
      constructor(canvas, labelsBox, leadersSvg) {
        this.canvas = canvas;
        this.labelsBox = labelsBox;
        this.leadersSvg = leadersSvg;
        this.ready = false;
        this.time = 0;
        this.detail = null;
        this.parts = [];
        this.labels = [];
        this.explodeTarget = 0;
        this.explodeT = 0;
        this.detailRadius = 1.6;
        this.stackSlot = 0.62;
        this._explodeSpanWorld = 3;
        // Эталонное управление 1:1 (OrbitControls1to1): орбита вокруг (0,0,0),
        // панорама детали — modelGroup.position, зум строго 4.2 … 18.0
        this.controls = null;
        this.modelGroup = null;
        this._texCache = new Map();
        this._lastW = -1; this._lastH = -1;
      }

      // ---------- СЦЕНА: студийный свет, тонмаппинг, процедурные текстуры ----------
      ensureScene() {
        if (this.ready) return;
        if (typeof THREE === 'undefined') return;
        const W = this.canvas.clientWidth || 1200;
        const H = this.canvas.clientHeight || 800;
        this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobilePerf() ? 1.5 : 1.75));
        this.renderer.outputEncoding = THREE.sRGBEncoding;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.15;
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        // Сцена изолятора статична (двигается только камера), поэтому карту
        // теней обновляем по требованию: при открытии и во время раскладки.
        // Это убирает повторный рендер 2048² shadow map каждый кадр.
        this.renderer.shadowMap.autoUpdate = false;
        this.renderer.shadowMap.needsUpdate = true;

        this.scene3D = new THREE.Scene();
        this.camera3 = new THREE.PerspectiveCamera(42, W / H, 0.05, 2000);

        // === СТУДИЙНАЯ СВЕТОСХЕМА (как в 3D-мозге) ===
        const hemi = new THREE.HemisphereLight(0xbcd7ff, 0x1e2638, 0.65);
        hemi.position.set(0, 12, 0);
        this.scene3D.add(hemi);
        const key = new THREE.DirectionalLight(0x7dd3fc, 1.05);
        key.position.set(6.5, 4.5, 5.5);
        key.castShadow = true;
        const shadowSize = isMobilePerf() ? 1024 : 2048;
        key.shadow.mapSize.set(shadowSize, shadowSize);
        key.shadow.camera.near = 0.5;
        key.shadow.camera.far = 30;
        key.shadow.camera.left = -9; key.shadow.camera.right = 9;
        key.shadow.camera.top = 9; key.shadow.camera.bottom = -9;
        key.shadow.bias = -0.0005;
        key.shadow.normalBias = 0.02;
        key.shadow.radius = 4;
        this.scene3D.add(key);
        const rim = new THREE.DirectionalLight(0xc4b5fd, 0.95);
        rim.position.set(-5.0, 3.5, -6.5);
        this.scene3D.add(rim);

        // Деталь свободно ЛЕВИТИРУЕТ в центре тёмной студийной комнаты:
        // каменные стены, плиточный пол далеко внизу и луч прожектора сверху.
        const bgC = document.createElement('canvas');
        bgC.width = bgC.height = 512;
        const bgCtx = bgC.getContext('2d');
        const bgGrad = bgCtx.createRadialGradient(256, 200, 24, 256, 256, 400);
        bgGrad.addColorStop(0, '#122032');
        bgGrad.addColorStop(0.5, '#0a1322');
        bgGrad.addColorStop(1, '#04070d');
        bgCtx.fillStyle = bgGrad;
        bgCtx.fillRect(0, 0, 512, 512);
        this.scene3D.background = new THREE.CanvasTexture(bgC);
        this.scene3D.fog = new THREE.FogExp2(0x04070d, 0.016);
        // Студийная комната с подвесным светильником и мягкой тенью на полу
        this.studioRoom = StudioRoomBuilder.build(this.scene3D);

        // Деталь живёт в modelGroup: панорама двигает его, масштаб — саму деталь
        this.modelGroup = new THREE.Group();
        this.scene3D.add(this.modelGroup);
        // Ровно один контроллер на канвас (без дублей слушателей)
        if (this.controls) this.controls.destroy();
        this.controls = new OrbitControls1to1(this.canvas, this.modelGroup, {
          minRadius: 4.5, maxRadius: 11.5, radius: 7.2,
          theta: 0.62, phi: 1.15, fov: 42, autoSpin: false, zoomPan: false
        });
        this.ready = true;
      }

      tissueTexture(hex, seed) {
        const k = hex + '_' + (seed || 0);
        if (this._texCache.has(k)) return this._texCache.get(k);
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        const g = c.getContext('2d');
        const base = '#' + (hex >>> 0).toString(16).padStart(6, '0');
        g.fillStyle = base;
        g.fillRect(0, 0, 256, 256);
        let s = ((seed || 1) * 9301 + 49297) % 233280;
        const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
        // мягкие клеточные поля
        for (let i = 0; i < 110; i++) {
          const x = rnd() * 256, y = rnd() * 256, r = 7 + rnd() * 28;
          const gr = g.createRadialGradient(x, y, 1, x, y, r);
          gr.addColorStop(0, rnd() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.18)');
          gr.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = gr;
          g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
        }
        // волокнистая структура ткани
        for (let i = 0; i < 70; i++) {
          const x = rnd() * 256, y = rnd() * 256, a = rnd() * Math.PI * 2, len = 26 + rnd() * 78;
          g.strokeStyle = `rgba(255,255,255,${0.03 + rnd() * 0.07})`;
          g.lineWidth = 1 + rnd();
          g.beginPath();
          g.moveTo(x, y);
          g.quadraticCurveTo(
            x + Math.cos(a) * len * 0.5 + (rnd() - 0.5) * 22,
            y + Math.sin(a) * len * 0.5 + (rnd() - 0.5) * 22,
            x + Math.cos(a) * len, y + Math.sin(a) * len
          );
          g.stroke();
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        this._texCache.set(k, tex);
        return tex;
      }

      // Волокнистая структура: радиальная (радужка) или концентрическая (хрусталик)
      fiberTexture(kind) {
        this._fiberCache = this._fiberCache || new Map();
        if (this._fiberCache.has(kind)) return this._fiberCache.get(kind);
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        const g = c.getContext('2d');
        g.fillStyle = '#808080';
        g.fillRect(0, 0, 256, 256);
        if (kind === 'radial') {
          // Волокна стромы радужки — от зрачка к периферии (с лёгкой извилистостью)
          for (let i = 0; i < 320; i++) {
            const a = (i / 320) * Math.PI * 2 + (i % 7) * 0.011;
            const w = 0.35 + (i % 5) * 0.16;
            const v = 110 + ((i * 37) % 90);
            g.strokeStyle = `rgba(${v},${v},${v},0.5)`;
            g.lineWidth = w;
            g.beginPath();
            g.moveTo(128 + Math.cos(a) * 26, 128 + Math.sin(a) * 26);
            g.quadraticCurveTo(
              128 + Math.cos(a + 0.06) * 90, 128 + Math.sin(a + 0.06) * 90,
              128 + Math.cos(a - 0.03) * 126, 128 + Math.sin(a - 0.03) * 126
            );
            g.stroke();
          }
        } else {
          // Волокна хрусталика — концентрические слои (ламеллы)
          for (let i = 0; i < 46; i++) {
            const r = 12 + i * 2.7;
            const v = 110 + ((i * 53) % 84);
            g.strokeStyle = `rgba(${v},${v},${v},0.5)`;
            g.lineWidth = 1.1 + (i % 3) * 0.7;
            g.beginPath();
            g.arc(128, 128, r, 0, Math.PI * 2);
            g.stroke();
          }
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        this._fiberCache.set(kind, tex);
        return tex;
      }

      layerMat(hex, opacity, seed, glow) {
        // Пул материалов: одинаковые слои переиспользуются между открытиями
        this._matCache = this._matCache || new Map();
        const texKind = this._texKind || null;
        const key = `${hex}_${opacity}_${seed || 1}_${glow || 0}_${this._fiberKind || 't'}_${texKind || ''}`;
        if (this._matCache.has(key)) return this._matCache.get(key);
        const tex = this.tissueTexture(muteHex(hex), seed || 1);
        // Процедурные карты нормалей + шероховатости (fBm/Вороной/Собель)
        let set = null;
        if (texKind === 'cortex') set = BioTextures.cortex();
        else if (texKind === 'folia') set = BioTextures.cerebellum();
        else if (texKind) set = BioTextures.fibrous(texKind);
        // Волокнистая нормаль (радужка/хрусталик) или общий микрорельеф ткани
        const bump = this._fiberKind ? this.fiberTexture(this._fiberKind) : tex;
        const m = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: tex,
          bumpMap: set ? set.roughnessMap : bump,
          bumpScale: this._fiberKind ? 0.032 : 0.022,
          roughness: 0.78,
          metalness: 0.03,
          transparent: true,
          opacity,
          side: THREE.DoubleSide,
          depthWrite: opacity >= 0.9
        });
        if (set) {
          m.normalMap = set.normalMap;
          m.normalScale = set.normalScale.clone();
          m.roughnessMap = set.roughnessMap;
          m.aoMap = set.aoMap || null;
          m.aoMapIntensity = 0.55;
        }
        if (glow) {
          m.emissive = new THREE.Color(muteHex(hex));
          // Минимальная подсветка 0.04–0.08 — только акцентные структуры
          m.emissiveIntensity = Math.min(0.05, glow);
        }
        m.__pooled = true;
        this._matCache.set(key, m);
        return m;
      }

      // Процедурный рельеф (борозды/извилины) поверх базовой геометрии
      reliefGeo(geo, amp, freq, seed) {
        const pos = geo.attributes.position;
        const v = new THREE.Vector3(), n = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i);
          n.copy(v).normalize();
          // 4 октавы вихревого поля + гребни извилин
          let f = 0, a = 1, fr = freq, norm = 0;
          for (let o = 0; o < 4; o++) {
            f += a * Math.sin(v.x * fr + seed + Math.cos(v.y * fr * 0.71 + seed * 1.31)) *
                     Math.cos(v.z * fr * 0.93 - seed * 0.77 + Math.sin(v.y * fr * 0.53));
            norm += a;
            a *= 0.5;
            fr *= 2.03;
          }
          f /= Math.max(0.001, norm);
          const band = Math.sin(f * 4.1 + seed * 2.1);
          const ridge = Math.pow(1 - Math.abs(band), 2.0);
          // §4: только мягкая крупная волна — без «лохматой» вершинной деформации
          const A = Math.min(amp, 0.02);
          v.addScaledVector(n, A * (0.72 * f + 0.28 * (ridge - 0.5)));
          pos.setXYZ(i, v.x, v.y, v.z);
        }
        pos.needsUpdate = true;
        geo.computeVertexNormals();
        return geo;
      }

      // ---------- ТОЛСТЫЕ 3D-СЛОИ (объёмные стенки, срезы тканей, скруглённые края) ----------

      // Толстая сферическая оболочка-сегмент: внешняя + внутренняя поверхности
      // и БОКОВЫЕ СТЕНКИ по кромкам — срез тканей виден с любого ракурса
      shellSegment(rOuter, wall, phiStart, phiLength, thetaStart, thetaLength, segs) {
        const rInner = Math.max(0.04, rOuter - wall);
        const u = segs || 26;
        const v = Math.max(10, Math.round(u * 0.72));
        const pos = [], idx = [];
        const push = (r, th, ph) => {
          pos.push(r * Math.sin(th) * Math.cos(ph), r * Math.cos(th), r * Math.sin(th) * Math.sin(ph));
          return pos.length / 3 - 1;
        };
        const grid = (r, flip) => {
          const base = pos.length / 3;
          for (let i = 0; i <= u; i++) {
            const th = thetaStart + thetaLength * i / u;
            for (let j = 0; j <= v; j++) {
              push(r, th, phiStart + phiLength * j / v);
            }
          }
          for (let i = 0; i < u; i++) {
            for (let j = 0; j < v; j++) {
              const a = base + i * (v + 1) + j, b = a + 1, c = a + v + 1, d = c + 1;
              if (flip) idx.push(a, b, c, b, d, c);
              else idx.push(a, c, b, b, c, d);
            }
          }
          return base;
        };
        const oB = grid(rOuter, false);
        const iB = grid(rInner, true);
        const O = (i, j) => oB + i * (v + 1) + j;
        const I = (i, j) => iB + i * (v + 1) + j;
        const quad = (a, b, c, d) => idx.push(a, b, c, b, d, c);
        // Боковые стенки срезов (4 кромки сегмента) — видимый «срез тканей»
        for (let i = 0; i < u; i++) {
          quad(O(i, 0), O(i + 1, 0), I(i, 0), I(i + 1, 0));
          quad(O(i, v), O(i + 1, v), I(i, v), I(i + 1, v));
        }
        for (let j = 0; j < v; j++) {
          quad(O(0, j), O(0, j + 1), I(0, j), I(0, j + 1));
          quad(O(u, j), O(u, j + 1), I(u, j), I(u, j + 1));
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        return geo;
      }

      // Объёмная подкова (ЛКТ и слои мозга): толстый блок со скруглёнными краями (bevel)
      horseshoeGeo(rOuter, rInner, arc, thickness) {
        const shape = new THREE.Shape();
        shape.absarc(0, 0, rOuter, -arc / 2, arc / 2, false);
        shape.absarc(0, 0, rInner, arc / 2, -arc / 2, true);
        shape.closePath();
        return new THREE.ExtrudeGeometry(shape, {
          depth: thickness,
          bevelEnabled: true,
          bevelThickness: 0.055,
          bevelSize: 0.055,
          bevelSegments: 3,
          curveSegments: 40
        });
      }

      // Толстое кольцо (радужка): объёмная пластина со скруглённым краем
      ringSlabGeo(rOuter, rInner, thickness) {
        const shape = new THREE.Shape();
        shape.absarc(0, 0, rOuter, 0, Math.PI * 2, false);
        const hole = new THREE.Path();
        hole.absarc(0, 0, rInner, 0, Math.PI * 2, true);
        shape.holes.push(hole);
        return new THREE.ExtrudeGeometry(shape, {
          depth: thickness,
          bevelEnabled: true,
          bevelThickness: 0.05,
          bevelSize: 0.05,
          bevelSegments: 3,
          curveSegments: 72
        });
      }

      // ---------- ПОСТРОЕНИЕ ДЕТАЛИ: слои-объекты для раскладки по частям ----------
      buildDetail(spec) {
        const grp = new THREE.Group();
        const layers = spec.layers;
        const parts = [];
        this._fiberKind = null;
        this._texKind = null;
        const push = (obj, i) => {
          obj.userData.layerIndex = i;
          obj.userData.name = layers[i].name;
          obj.userData.sub = layers[i].sub;
          obj.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
          grp.add(obj);
          parts.push(obj);
          return obj;
        };

        switch (spec.family) {
          case 'cornea': {
            this._texKind = 'long';
            // 6 гистологических слоёв: купольные оболочки переменной толщины.
            // Шаг считается от общего числа слоёв — стек не «схлопывается» в центре.
            const count = layers.length;
            const rOuter = 1.92;
            const totalWall = 0.52;
            const step = totalWall / count;
            layers.forEach((L, i) => {
              const r = rOuter - i * step;
              const wall = step * 0.86;
              const geo = this.shellSegment(r, wall, -Math.PI * 0.72, Math.PI * 1.44, 0, Math.PI * 0.44, 30);
              const m = new THREE.Mesh(geo, this.layerMat(L.color, i === 0 ? 0.42 : 0.8, i + 1, L.glow));
              push(m, i);
            });
            break;
          }
          case 'sclera': {
            this._texKind = 'long';
            const count = layers.length;
            const rOuter = 2.08;
            const step = 0.34 / count;
            layers.forEach((L, i) => {
              const r = rOuter - i * step;
              const geo = this.shellSegment(r, step * 0.84, -Math.PI * 0.86, Math.PI * 1.72, Math.PI * 0.08, Math.PI * 0.84, 32);
              const m = new THREE.Mesh(geo, this.layerMat(L.color, i === 0 ? 0.5 : 0.88, i + 21, L.glow));
              push(m, i);
            });
            break;
          }
          case 'choroid': {
            this._texKind = 'long';
            const count = layers.length;
            const rOuter = 2.0;
            const step = 0.28 / count;
            layers.forEach((L, i) => {
              const r = rOuter - i * step;
              const geo = this.shellSegment(r, step * 0.84, -Math.PI * 0.8, Math.PI * 1.6, Math.PI * 0.1, Math.PI * 0.8, 32);
              const m = new THREE.Mesh(geo, this.layerMat(L.color, i === count - 1 ? 0.6 : 0.9, i + 31, L.glow));
              push(m, i);
            });
            break;
          }
          case 'retina': {
            this._texKind = 'long';
            // 10 слоёв: тонкие оболочки с видимым срезом — читаются как гистология
            const count = layers.length;
            const rOuter = 1.94;
            const step = 0.5 / count;
            layers.forEach((L, i) => {
              const r = rOuter - i * step;
              const geo = this.shellSegment(r, step * 0.82, -Math.PI * 0.78, Math.PI * 1.56, Math.PI * 0.12, Math.PI * 0.76, 34);
              const m = new THREE.Mesh(geo, this.layerMat(L.color, i === 9 ? 0.45 : 0.92, i + 41, L.glow));
              push(m, i);
            });
            break;
          }
          case 'ciliary': {
            this._fiberKind = 'radial';
            const count = layers.length;
            layers.forEach((L, i) => {
              const R = 1.12 - i * 0.09;
              const tube = 0.15 - i * 0.018;
              const geo = new THREE.TorusGeometry(R, tube, 20, 110, Math.PI * 1.55);
              const m = new THREE.Mesh(geo, this.layerMat(L.color, 0.92, i + 55, L.glow));
              m.rotation.z = Math.PI * 0.72;
              m.position.z = i * 0.14 - 0.2;
              push(m, i);
            });
            break;
          }
          case 'chambers': {
            this._texKind = 'long';
            // Передняя камера — прозрачная линза-мениск, задняя — узкое кольцо,
            // угол — тор с трабекулярной сетью и шлеммовым каналом
            const ant = new THREE.Mesh(
              this.shellSegment(1.24, 0.16, -Math.PI * 0.5, Math.PI, 0, Math.PI * 0.42, 30),
              this.layerMat(layers[0].color, 0.3, 61, 0.05)
            );
            push(ant, 0);
            const post = new THREE.Mesh(
              new THREE.TorusGeometry(0.86, 0.075, 18, 96),
              this.layerMat(layers[1].color, 0.45, 62, 0)
            );
            post.position.z = 0.5;
            push(post, 1);
            const angle = new THREE.Group();
            const meshwork = new THREE.Mesh(
              new THREE.TorusGeometry(1.02, 0.055, 16, 120),
              this.layerMat(layers[2].color, 0.95, 63, 0.16)
            );
            angle.add(meshwork);
            const schlemm = new THREE.Mesh(
              new THREE.TorusGeometry(1.11, 0.028, 12, 120),
              this.layerMat(0x9fd8ee, 0.95, 64, 0.3)
            );
            schlemm.position.z = 0.03;
            angle.add(schlemm);
            angle.position.z = 0.62;
            push(angle, 2);
            break;
          }
          case 'vitreous': {
            this._texKind = 'long';
            const count = layers.length;
            layers.forEach((L, i) => {
              const r = 1.5 - i * 0.24;
              const geo = sphereGeo(r, 64, 44);
              const m = new THREE.Mesh(geo, this.layerMat(L.color, i === 2 ? 0.16 : 0.34, i + 71, L.glow));
              push(m, i);
            });
            // Сеть коллагеновых волокон в центральном геле
            const fiberGrp = new THREE.Group();
            for (let i = 0; i < 26; i++) {
              const a = (i / 26) * Math.PI * 2;
              const b = Math.sin(i * 1.7) * 0.8;
              const pts = [];
              for (let t = 0; t <= 1.0001; t += 0.125) {
                const rr = 1.24 * Math.sqrt(Math.max(0, 1 - (t - 0.5) * (t - 0.5)));
                pts.push(new THREE.Vector3(
                  Math.cos(a + t * 0.5) * rr,
                  Math.sin(a + t * 0.5) * rr,
                  (t - 0.5) * 1.7 + b * 0.1
                ));
              }
              const curve = new THREE.CatmullRomCurve3(pts);
              fiberGrp.add(new THREE.Mesh(
                new THREE.TubeGeometry(curve, 24, 0.012, 6, false),
                this.layerMat(0xd7f0fb, 0.35, 90 + i, 0.05)
              ));
            }
            parts[parts.length - 1].add(fiberGrp);
            break;
          }
          case 'lens': {
            this._fiberKind = 'rings';
            this._texKind = 'rings';
            // Объёмные слои хрусталика: реальная глубина (радиальный шаг 0.42)
            layers.forEach((L, i) => {
              const r = 1.5 - i * 0.34;
              const geo = sphereGeo(r, 80, 56);
              const m = new THREE.Mesh(geo, this.layerMat(L.color, i === 0 || i === 3 ? 0.52 : 0.6, i + 3, L.glow));
              m.scale.set(0.84, 1.06, 0.64);
              push(m, i);
            });
            break;
          }
          case 'iris': {
            this._fiberKind = 'radial';
            this._texKind = 'radial';
            // Толстые кольца-пластины (0.42) со скруглённым краем и волокнистой текстурой
            layers.forEach((L, i) => {
              const geo = this.ringSlabGeo(1.32, 0.5, 0.42);
              const m = new THREE.Mesh(geo, this.layerMat(L.color, 0.92, i + 5, L.glow));
              m.position.z = (i - 2) * 0.56;
              push(m, i);
            });
            // Радиальные гребни стромы + крипты Фукса + зрачковая кайма:
            // объёмный рельеф передней поверхности радужки
            const ridges = new THREE.Group();
            for (let i = 0; i < 28; i++) {
              const a = (i / 28) * Math.PI * 2;
              const ridge = new THREE.Mesh(
                new THREE.BoxGeometry(0.66, 0.055, 0.11),
                this.layerMat(layers[1].color, 0.9, 40 + i, 0)
              );
              ridge.position.set(Math.cos(a) * 0.86, Math.sin(a) * 0.86, 0.26);
              ridge.rotation.z = a;
              ridges.add(ridge);
            }
            // Крипты Фукса — углубления-бугорки между гребнями
            for (let i = 0; i < 14; i++) {
              const a = (i / 14) * Math.PI * 2 + 0.11;
              const crypt = new THREE.Mesh(
                sphereGeo(0.075, 24, 18),
                this.layerMat(layers[4].color, 0.95, 70 + i, 0)
              );
              crypt.position.set(Math.cos(a) * 0.66, Math.sin(a) * 0.66, 0.22);
              crypt.scale.set(1, 0.7, 0.55);
              ridges.add(crypt);
            }
            // Зрачковая кайма (margo pupillaris) — кольцевой валик сфинктера
            const pupilRim = new THREE.Mesh(
              new THREE.TorusGeometry(0.52, 0.045, 20, 96),
              this.layerMat(layers[2].color, 0.95, 88, layers[2].glow)
            );
            pupilRim.position.z = 0.3;
            ridges.add(pupilRim);
            parts[2].add(ridges);
            break;
          }
          case 'eyewall': {
            this._texKind = 'long';
            // 5 толстых сегментов сферической оболочки с видимым срезом тканей по краям
            layers.forEach((L, i) => {
              const r = 1.95 - i * 0.38;
              const wall = Math.min(0.44, Math.max(0.3, r - 0.12));
              const geo = this.shellSegment(r, wall, -Math.PI * 0.76, Math.PI * 1.52, Math.PI * 0.06, Math.PI * 0.88, 30);
              const m = new THREE.Mesh(geo, this.layerMat(L.color, i === 0 ? 0.55 : 0.8, i + 7, L.glow));
              push(m, i);
            });
            break;
          }
          case 'eyeball_full': {
            this._texKind = 'long';
            // === ГЛАЗНОЕ ЯБЛОКО В СБОРЕ (ПЗО 24 мм) ===
            // Склера с передним отверстием, роговица впаяна в лимб без щели,
            // радужка с корнем у цилиарного тела, хрусталик на 70 связках Цинна.
            const halfPi = Math.PI / 2;
            const R = 1.55;
            const openA = 0.62;
            const limbZ = R * Math.cos(openA);
            const limbR = R * Math.sin(openA);
            const frontCut = (rad) => {
              const g = sphereGeo(rad, 96, 64, 0, Math.PI * 2, openA, Math.PI - openA);
              g.rotateX(halfPi);
              return g;
            };

            // 1. Роговица + шов лимба
            const corneaR = 1.02, corneaA = 1.08;
            const cornea = new THREE.Mesh(
              sphereGeo(corneaR, 96, 64, 0, Math.PI * 2, 0, corneaA),
              this.layerMat(layers[0].color, 0.14, 3, layers[0].glow)
            );
            cornea.rotation.x = halfPi;
            cornea.position.z = limbZ - corneaR * Math.cos(corneaA);
            const limbus = new THREE.Mesh(
              new THREE.TorusGeometry(limbR, 0.03, 14, 96),
              this.layerMat(0xb98a7a, 0.92, 4, 0.06)
            );
            limbus.position.z = limbZ;
            const anterior = new THREE.Group();
            anterior.add(cornea, limbus);
            push(anterior, 0);

            // 2. Радужка: строма, сфинктер, дилататор
            const irisZ = limbZ - 0.20;
            const iris = new THREE.Group();
            iris.add(new THREE.Mesh(
              this.ringSlabGeo(limbR * 0.98, 0.32, 0.05),
              this.layerMat(layers[1].color, 0.97, 5, layers[1].glow)
            ));
            const sphincter = new THREE.Mesh(
              new THREE.TorusGeometry(0.28, 0.035, 16, 96),
              this.layerMat(0x2b87a3, 0.98, 6, 0.12)
            );
            sphincter.position.z = 0.035;
            const dilator = new THREE.Mesh(
              new THREE.TorusGeometry(limbR * 0.92, 0.025, 14, 96),
              this.layerMat(0x1f6d88, 0.9, 7, 0.1)
            );
            dilator.position.z = 0.035;
            iris.add(sphincter, dilator);
            iris.position.z = irisZ;
            push(iris, 1);

            // 3. Двояковыпуклый хрусталик на 70 цинновых связках + цилиарное тело
            const lensZ = irisZ - 0.28;
            const lens = new THREE.Group();
            const lensBody = new THREE.Mesh(
              sphereGeo(0.40, 72, 48),
              this.layerMat(layers[2].color, 0.52, 9, layers[2].glow)
            );
            lensBody.scale.set(1, 1, 0.62);
            lens.add(lensBody);
            const zonulePts = [];
            for (let zi = 0; zi < 70; zi++) {
              const za = (zi / 70) * Math.PI * 2;
              zonulePts.push(
                Math.cos(za) * 0.40, Math.sin(za) * 0.40, 0,
                Math.cos(za) * (limbR - 0.04), Math.sin(za) * (limbR - 0.04), 0.02
              );
            }
            const zonuleGeo = new THREE.BufferGeometry();
            zonuleGeo.setAttribute('position', new THREE.Float32BufferAttribute(zonulePts, 3));
            lens.add(new THREE.LineSegments(zonuleGeo, new THREE.LineBasicMaterial({
              color: 0xe8c4a0, transparent: true, opacity: 0.7
            })));
            lens.add(new THREE.Mesh(
              new THREE.TorusGeometry(limbR - 0.02, 0.055, 16, 96),
              this.layerMat(0xc98a63, 0.9, 11, 0.1)
            ));
            lens.position.z = lensZ;
            push(lens, 2);

            // 4. Стекловидное тело
            const vitreous = new THREE.Mesh(
              sphereGeo(1.34, 72, 48),
              this.layerMat(layers[3].color, 0.06, 13, 0)
            );
            vitreous.scale.set(1, 1, 1.02);
            vitreous.position.z = -0.06;
            push(vitreous, 3);

            // 5. Сетчатка с макулой и диском зрительного нерва
            const retina = new THREE.Group();
            retina.add(new THREE.Mesh(
              frontCut(1.44),
              this.layerMat(layers[4].color, 0.30, 15, layers[4].glow)
            ));
            const macula = new THREE.Mesh(
              new THREE.CircleGeometry(0.14, 48),
              this.layerMat(0x8a3b2e, 0.95, 17, 0.08)
            );
            macula.position.z = -1.42;
            macula.rotation.y = Math.PI;
            const opticDisc = new THREE.Mesh(
              new THREE.CircleGeometry(0.09, 40),
              this.layerMat(0xf5c542, 0.95, 19, 0.22)
            );
            opticDisc.position.set(0.32, 0.10, -1.39);
            opticDisc.rotation.y = Math.PI;
            retina.add(macula, opticDisc);
            push(retina, 4);

            // 6. Фиброзная склера с отверстием лимба и началом зрительного нерва
            const sclera = new THREE.Group();
            sclera.add(new THREE.Mesh(
              frontCut(R),
              this.layerMat(layers[5].color, 0.06, 21, 0)
            ));
            const nerveSheath = new THREE.Mesh(
              new THREE.CylinderGeometry(0.19, 0.25, 1.15, 40),
              this.layerMat(0xe8d9b0, 0.7, 23, 0.08)
            );
            nerveSheath.rotation.x = halfPi;
            nerveSheath.position.set(0.32, 0.10, -1.95);
            const nerveCore = new THREE.Mesh(
              new THREE.CylinderGeometry(0.10, 0.13, 1.3, 32),
              this.layerMat(0xf5c542, 0.9, 25, 0.2)
            );
            nerveCore.rotation.x = halfPi;
            nerveCore.position.set(0.32, 0.10, -2.0);
            sclera.add(nerveSheath, nerveCore);
            push(sclera, 5);
            break;
          }
          case 'photoreceptor': {
            this._texKind = 'radial';
            const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.54, 1.7, 48), this.layerMat(layers[0].color, 0.95, 11, layers[0].glow));
            outer.position.y = 1.3;
            push(outer, 0);
            const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.38, 1.25, 48), this.layerMat(layers[1].color, 0.95, 12, layers[1].glow));
            inner.position.y = -0.35;
            push(inner, 1);
            const tail = new THREE.Group();
            const nucleus = new THREE.Mesh(sphereGeo(0.52, 40, 28), this.layerMat(layers[2].color, 0.95, 13, layers[2].glow));
            nucleus.position.y = -1.35;
            const syn = new THREE.Mesh(sphereGeo(0.34, 32, 22), this.layerMat(layers[2].color, 0.95, 14, layers[2].glow));
            syn.position.y = -2.05;
            tail.add(nucleus, syn);
            push(tail, 2);
            break;
          }
          case 'nerve': {
            this._texKind = 'long';
            // Толстые концентрические цилиндры оболочек + пучки аксонов
            layers.forEach((L, i) => {
              const r = 1.15 - i * 0.32;
              const geo = new THREE.CylinderGeometry(r, r, 2.3, 56);
              const m = new THREE.Mesh(geo, this.layerMat(L.color, i === 3 ? 0.95 : 0.55, i + 9, L.glow));
              push(m, i);
            });
            break;
          }
          case 'lgn': {
            this._texKind = 'radial';
            // 6 объёмных подковообразных блоков (1–2 магноцеллюлярные, 3–6 парвоцеллюлярные)
            // с толщиной 0.42, зазорами и выносными подписями справа
            layers.forEach((L, i) => {
              const geo = this.horseshoeGeo(1.25, 0.52, Math.PI * 1.22, 0.42);
              const m = new THREE.Mesh(geo, this.layerMat(L.color, 0.92, i + 15, L.glow));
              m.position.y = (i - 2.5) * 0.58;
              m.rotation.x = -Math.PI / 2;
              push(m, i);
            });
            break;
          }
          case 'cerebellum': {
            this._texKind = 'folia';
            const cortexGeo = this.reliefGeo(sphereGeo(1, 128, 96), 0.05, 20, 3.3);
            const cortex = new THREE.Mesh(cortexGeo, this.layerMat(layers[0].color, 0.6, 17, layers[0].glow));
            cortex.scale.set(1.85, 1.35, 1.45);
            push(cortex, 0);
            const white = new THREE.Group();
            const core = new THREE.Mesh(sphereGeo(0.82, 64, 48), this.layerMat(layers[1].color, 0.85, 18, layers[1].glow));
            core.scale.set(1.85, 1.35, 1.45);
            white.add(core);
            // тракты белого вещества — «дерево жизни»
            [0, 1, -1].forEach((s, k) => {
              const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(0, -1.0, 0),
                new THREE.Vector3(0.55 * s, -0.2, 0.15 * s),
                new THREE.Vector3(1.05 * s, 0.75, 0.35 * s)
              ]);
              const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.075, 12, false), this.layerMat(layers[1].color, 0.95, 19 + k, layers[1].glow));
              white.add(tube);
            });
            push(white, 1);
            const dentate = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.16, 20, 48, Math.PI * 1.35), this.layerMat(layers[2].color, 0.95, 22, layers[2].glow));
            dentate.position.y = -0.15;
            dentate.rotation.set(Math.PI / 2, 0, 0.4);
            push(dentate, 2);
            break;
          }
          case 'brainstem': {
            this._texKind = 'long';
            const tectum = new THREE.Mesh(sphereGeo(1, 80, 56), this.layerMat(layers[0].color, 0.55, 23, layers[0].glow));
            tectum.scale.set(1.15, 1.8, 1.15);
            push(tectum, 0);
            const tracts = new THREE.Group();
            const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.6, 3.2, 56), this.layerMat(layers[1].color, 0.8, 24, layers[1].glow));
            tracts.add(inner);
            [0.35, -0.35].forEach((x, k) => {
              const t = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 3.1, 16), this.layerMat(layers[1].color, 0.95, 25 + k, layers[1].glow));
              t.position.x = x;
              tracts.add(t);
            });
            push(tracts, 1);
            const nuclei = new THREE.Group();
            [[0, 0.85, 0.35], [0, -0.15, 0.45], [0, -1.1, 0.3]].forEach((p, k) => {
              const s = new THREE.Mesh(sphereGeo(0.34, 32, 24), this.layerMat(layers[2].color, 0.95, 27 + k, layers[2].glow));
              s.position.set(p[0], p[1], p[2]);
              nuclei.add(s);
            });
            push(nuclei, 2);
            break;
          }
          case 'thalamus': {
            this._texKind = 'radial';
            const capsule = new THREE.Mesh(sphereGeo(1, 80, 56), this.layerMat(layers[0].color, 0.42, 31, layers[0].glow));
            capsule.scale.set(1.55, 1.15, 1.3);
            push(capsule, 0);
            const lamina = new THREE.Mesh(sphereGeo(1, 64, 48), this.layerMat(layers[1].color, 0.72, 32, layers[1].glow));
            lamina.scale.set(1.12, 0.82, 0.95);
            push(lamina, 1);
            const nuclei = new THREE.Group();
            [[-0.32, 0.18, 0.1], [0.36, -0.12, -0.06], [0, -0.3, 0.28]].forEach((p, k) => {
              const s = new THREE.Mesh(sphereGeo(0.42, 40, 28), this.layerMat(layers[2].color, 0.95, 33 + k, layers[2].glow));
              s.position.set(p[0], p[1], p[2]);
              nuclei.add(s);
            });
            push(nuclei, 2);
            break;
          }
          case 'hippocampus': {
            this._texKind = 'long';
            layers.forEach((L, i) => {
              const geo = new THREE.TorusGeometry(1.25 - i * 0.28, 0.3 - i * 0.06, 24, 64, Math.PI * 1.25);
              const m = new THREE.Mesh(geo, this.layerMat(L.color, 0.88, 35 + i, L.glow));
              m.rotation.set(Math.PI / 2, 0, -Math.PI * 0.15);
              push(m, i);
            });
            break;
          }
          case 'callosum': {
            this._texKind = 'long';
            layers.forEach((L, i) => {
              const geo = new THREE.TorusGeometry(1.7 - i * 0.32, 0.34 - i * 0.07, 24, 72, Math.PI * 0.95);
              const m = new THREE.Mesh(geo, this.layerMat(L.color, 0.85, 38 + i, L.glow));
              m.rotation.set(Math.PI / 2, 0, Math.PI * 0.02);
              push(m, i);
            });
            break;
          }
          case 'chiasm': {
            this._texKind = 'long';
            // Носовые перекрещивающиеся волокна (X-образный перекрёст)
            const nasal = new THREE.Group();
            [1, -1].forEach((s, k) => {
              const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(2.1 * s, -0.35, 1.1),
                new THREE.Vector3(0.55 * s, -0.35, 0.25),
                new THREE.Vector3(-1.15 * s, -0.35, -0.7),
                new THREE.Vector3(-2.1 * s, -0.35, -1.15)
              ]);
              const t = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.22, 18, false), this.layerMat(layers[0].color, 0.95, 41 + k, layers[0].glow));
              nasal.add(t);
            });
            push(nasal, 0);
            const temporal = new THREE.Group();
            [1, -1].forEach((s, k) => {
              const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(2.1 * s, 0.4, 1.1),
                new THREE.Vector3(1.0 * s, 0.4, 0.2),
                new THREE.Vector3(0.2 * s, 0.4, -0.55),
                new THREE.Vector3(0.05 * s, 0.4, -1.15)
              ]);
              const t = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.20, 18, false), this.layerMat(layers[1].color, 0.95, 43 + k, layers[1].glow));
              temporal.add(t);
            });
            push(temporal, 1);
            const sheath = new THREE.Mesh(sphereGeo(1, 64, 44), this.layerMat(layers[2].color, 0.28, 45, layers[2].glow));
            sheath.scale.set(2.55, 1.15, 1.7);
            push(sheath, 2);
            break;
          }
          case 'ciliary': {
            this._texKind = 'radial';
            layers.slice(0, 3).forEach((L, i) => {
              const r = 1.62 - i * 0.46;
              const wall = Math.min(0.42, Math.max(0.3, r - 0.1));
              const geo = this.shellSegment(r, wall, -Math.PI * 0.7, Math.PI * 1.4, Math.PI * 0.3, Math.PI * 0.42, 26);
              const m = new THREE.Mesh(geo, this.layerMat(L.color, 0.6, 47 + i, L.glow));
              push(m, i);
            });
            // Ресничные отростки и связки Цинна (объёмные, с реальной глубиной)
            const folds = new THREE.Group();
            for (let i = 0; i < 14; i++) {
              const a = (i / 14) * Math.PI * 2;
              const f = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.06, 0.62, 12), this.layerMat(layers[3].color, 0.95, 61, layers[3].glow));
              f.position.set(Math.cos(a) * 1.15, 0.5, Math.sin(a) * 1.15);
              f.rotation.set(Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6);
              folds.add(f);
            }
            push(folds, 3);
            break;
          }
          default: {
            // 'cortex': доли, извилины, зрительные поля — кора с рельефом борозд,
            // тракты белого вещества и глубинные ядра
            this._texKind = 'cortex';
            const cortexGeo = this.reliefGeo(sphereGeo(1, 128, 96), 0.09, 7.4, 2.7);
            const cortex = new THREE.Mesh(cortexGeo, this.layerMat(layers[0].color, 0.52, 51, layers[0].glow));
            cortex.scale.set(1.7, 1.4, 1.55);
            push(cortex, 0);
            const white = new THREE.Group();
            const core = new THREE.Mesh(sphereGeo(1, 64, 48), this.layerMat(layers[1].color, 0.8, 52, layers[1].glow));
            core.scale.set(1.28, 1.02, 1.18);
            white.add(core);
            [0, 1, -1, 2, -2].forEach((s, k) => {
              const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(0, -0.85, 0),
                new THREE.Vector3(0.42 * s, -0.1, 0.18 * s),
                new THREE.Vector3(0.92 * s, 0.95, 0.55 * s)
              ]);
              const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.07, 12, false), this.layerMat(layers[1].color, 0.95, 53 + k, layers[1].glow));
              white.add(tube);
            });
            push(white, 1);
            const nuclei = new THREE.Group();
            [[-0.35, -0.15, 0.2], [0.38, 0.1, -0.12], [0, -0.35, -0.25]].forEach((p, k) => {
              const s = new THREE.Mesh(sphereGeo(0.34, 32, 24), this.layerMat(layers[2].color, 0.95, 58 + k, layers[2].glow));
              s.position.set(p[0], p[1], p[2]);
              nuclei.add(s);
            });
            push(nuclei, 2);
            break;
          }
        }

        parts.forEach(p => {
          p.userData.home = p.position.clone();
          p.userData.homeScale = p.scale.clone();
        });
        this.parts = parts;
        return grp;
      }

      // ---------- ВЫНОСНЫЕ ПОДПИСИ СЛОЁВ (leader lines) ----------
      buildLabels() {
        if (this.labelsBox) this.labelsBox.innerHTML = '';
        if (this.leadersSvg) this.leadersSvg.innerHTML = '';
        this.labels = [];
        this.parts.forEach((part) => {
          const el = document.createElement('div');
          el.className = 'iso3d-label';
          el.innerHTML = `${part.userData.name || ''}${part.userData.sub ? ` <span class="lbl-sub">${part.userData.sub}</span>` : ''}`;
          if (this.labelsBox) this.labelsBox.appendChild(el);
          // Техническая выноска-ломаная + светящийся якорь ровно на 3D-слое
          const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
          line.setAttribute('fill', 'none');
          line.setAttribute('stroke', 'rgba(56, 189, 248, 0.85)');
          line.setAttribute('stroke-width', '1.2');
          line.setAttribute('stroke-linejoin', 'round');
          line.setAttribute('stroke-linecap', 'round');
          if (this.leadersSvg) this.leadersSvg.appendChild(line);
          const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          dot.setAttribute('r', '3.5');
          dot.setAttribute('fill', '#38bdf8');
          dot.setAttribute('stroke', 'rgba(7, 11, 20, 0.95)');
          dot.setAttribute('stroke-width', '1.5');
          if (this.leadersSvg) this.leadersSvg.appendChild(dot);
          this.labels.push({ el, dot, line, part, ax: 0, ay: 0, tx: 0, ty: 0, w: 0 });
        });
      }

      updateLabels() {
        const W = this.canvas.clientWidth || 1200;
        const H = this.canvas.clientHeight || 800;
        const show = (this.explodeT > 0.28);
        // Пока деталь собрана, подписи скрыты: не тратим кадр на projection,
        // чтение offsetWidth и перезапись style у каждого слоя.
        if (!show) {
          if (!this._labelsHidden) {
            this.labels.forEach(L => {
              L.el.classList.remove('visible');
              if (L.line) L.line.style.display = 'none';
              if (L.dot) L.dot.style.display = 'none';
            });
            this._labelsHidden = true;
          }
          return;
        }
        this._labelsHidden = false;
        const flat = this.explodeT > 0.5; // сетка: подписи над своими слоями
        const tmp = this._tmpV || (this._tmpV = new THREE.Vector3());
        const box = this._labelBox || (this._labelBox = new THREE.Box3());
        this.labels.forEach((L) => {
          const part = L.part;
          // Верх силуэта считаем по 8 углам локального bbox: центральная
          // кромка ниже видимой макушки купола, из-за чего подпись залезала
          // на слой. Углы кэшированы, поэтому это 8 проекций без Box3.
          let corners = part.userData.isoBase && part.userData.isoBase.corners;
          let local = !!(corners && corners.length === 8);
          if (!local) {
            box.setFromObject(part);
            corners = [];
            for (const cx of [box.min.x, box.max.x])
              for (const cy of [box.min.y, box.max.y])
                for (const cz of [box.min.z, box.max.z])
                  corners.push(new THREE.Vector3(cx, cy, cz));
          }
          part.updateWorldMatrix(true, false);
          let top = Infinity, sumX = 0, count = 0;
          for (const corner of corners) {
            tmp.copy(corner);
            if (local) tmp.applyMatrix4(part.matrixWorld);
            tmp.project(this.camera3);
            const sx = (tmp.x * 0.5 + 0.5) * W;
            const sy = (-tmp.y * 0.5 + 0.5) * H;
            if (!isFinite(sx) || !isFinite(sy)) continue;
            if (sy < top) top = sy;
            sumX += sx;
            count++;
          }
          L.ax = count ? sumX / count : 0;
          L.ay = top;
          L.bad = !(count && isFinite(L.ax) && isFinite(L.ay));
          if (L.bad) {
            L.el.classList.remove('visible');
            if (L.line) L.line.style.display = 'none';
            if (L.dot) L.dot.style.display = 'none';
            return;
          }
          // offsetWidth читаем ОДИН раз при первом кадре метки:
          // в requestAnimationFrame это вызывало принудительный reflow и дёрганье
          if (!L.w) { L.w = L.el.offsetWidth || 120; L.h = L.el.offsetHeight || 18; }
          L.tx = L.ax - L.w / 2;
          L.ty = L.ay - (flat ? 26 : 12);
        });
        // Держим таблички в пределах сцены
        this.labels.forEach(L => {
          if (L.bad) return;
          L.ty = Math.max(58, Math.min(H - 90, L.ty));
          L.tx = Math.max(16, Math.min(W - (flat ? L.w : 120) - 12, L.tx));
        });
        // Разводим только реально пересекающиеся таблички: в сетке их
        // немного, поэтому O(n²) по 6–10 элементам дешевле, чем «каша».
        const placed = [];
        this.labels.slice().sort((a, b) => a.ty - b.ty).forEach(L => {
          if (L.bad) return;
          const lw = L.w || 120, lh = L.h || 18;
          for (let guard = 0; guard < 10; guard++) {
            const hit = placed.find(P => {
              const pw = P.w || 120, ph = P.h || 18;
              return Math.abs(P.ty - L.ty) < (ph + lh) / 2 + 12 &&
                Math.abs((P.tx + pw / 2) - (L.tx + lw / 2)) < (pw + lw) / 2 + 10;
            });
            if (!hit) break;
            const ph = hit.h || 18;
            L.ty = hit.ty + (ph + lh) / 2 + 12;
          }
          L.ty = Math.max(58, Math.min(H - 90, L.ty));
          placed.push(L);
        });
        // Экранные координаты сглаживаются (0.2 за кадр) — подписи плывут
        // вслед за слоями, но не дёргаются на каждом пересчёте сетки.
        this.labels.forEach(L => {
          if (L.bad) return;
          // Без инерции: позиции уже разведены по сетке, а сглаживание
          // заставляло соседние таблички на секунду наезжать друг на друга.
          L.sx = L.tx;
          L.sy = L.ty;
          // L.sx — левый край таблички (его же использует выноска), поэтому
          // не вычитаем половину ширины повторно: иначе подпись уезжает влево.
          L.el.style.transform = `translate(${L.sx.toFixed(1)}px, ${(L.sy - 11).toFixed(1)}px)`;
          L.el.classList.toggle('visible', show);
          if (show) {
            const sx = L.ax, sy = L.ay;
            // Выноска заканчивается в нижней грани СВОЕЙ таблички
            const ex = Math.max(L.sx + 8, Math.min(L.sx + L.w - 8, L.ax));
            const ey = L.sy + 12;
            let pts;
            if (flat) {
              const dxs = ex - sx;
              const px = sx + Math.sign(dxs || 1) * Math.min(26, Math.abs(dxs) * 0.6 + 4);
              const shelfY = sy - 16;
              pts = `${sx.toFixed(1)},${sy.toFixed(1)} ${px.toFixed(1)},${shelfY.toFixed(1)} ${ex.toFixed(1)},${shelfY.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`;
            } else {
              pts = `${sx.toFixed(1)},${sy.toFixed(1)} ${(sx + 14).toFixed(1)},${(sy - 8).toFixed(1)} ${(L.sx - 5).toFixed(1)},${L.sy.toFixed(1)}`;
            }
            L.line.setAttribute('points', pts);
            L.line.style.display = '';
            if (L.dot) {
              L.dot.setAttribute('cx', sx.toFixed(1));
              L.dot.setAttribute('cy', sy.toFixed(1));
              L.dot.style.display = '';
            }
          } else {
            L.line.style.display = 'none';
            if (L.dot) L.dot.style.display = 'none';
          }
        });
      }

      // ---------- УПРАВЛЕНИЕ: эталонный контроллер 1:1 (OrbitControls1to1) ----------
      initControls() {
        if (this._controlsInit) return;
        this._controlsInit = true;
        // Сцена и modelGroup должны существовать ДО создания контроллера
        this.ensureScene();
        if (!this.controls) {
          this.controls = new OrbitControls1to1(this.canvas, this.modelGroup, {
            minRadius: 4.5, maxRadius: 11.5, radius: 7.2,
            theta: 0.62, phi: 1.15, fov: 42, autoSpin: false, zoomPan: false
          });
        }
      }



      // Собрать материалы слоёв (пул переиспользуется между открытиями)
      layerMats() {
        const mats = [];
        this.parts.forEach(p => p.traverse(o => {
          if (o.isMesh && o.material) {
            const ms = Array.isArray(o.material) ? o.material : [o.material];
            ms.forEach(m => { if (mats.indexOf(m) < 0) mats.push(m); });
          }
        }));
        return mats;
      }

      // ---------- ЖИЗНЕННЫЙ ЦИКЛ ----------
      open(key) {
        this.ensureScene();
        if (!this.ready) return;
        this.disposeDetail();
        this.explodeTarget = 0; this.explodeT = 0;
        // Чистое пространство для новой детали: ни сдвига, ни старых подписей
        this.modelGroup.position.set(0, 0, 0);
        this.modelGroup.rotation.set(0, 0, 0);
        this.parts = [];
        this.labels = [];
        const spec = isoSpecFor(key);
        this.detail = this.buildDetail(spec);
        this.modelGroup.add(this.detail);
        // Центрирование и нормализация: диаметр детали ~3.2 единицы (радиус 1.6)
        const box = new THREE.Box3().setFromObject(this.detail);
        const center = box.getCenter(new THREE.Vector3());
        const sphere = box.getBoundingSphere(new THREE.Sphere());
        const r0 = Math.max(0.001, sphere.radius);
        const k = 1.6 / r0;
        this.detail.scale.setScalar(k);
        // Точное центрирование с учётом масштаба группы — деталь всегда по центру кадра
        this.detail.position.copy(center).multiplyScalar(-k);
        this.detailRadius = 1.6;
        this.stackSlot = 0.62;

        this.buildLabels();
        // Горизонтальная полоса слоёв: габариты считаются по реальным мешам
        this.layoutExplode();
        this.fitExplodeCamera(false);
        // 100% гарантированное появление: всё видимо, в кадре, без клиппинга
        this.detail.traverse(o => {
          if (!o.isMesh) return;
          o.visible = true;
          o.frustumCulled = false;
          o.renderOrder = 2;
          // Мягкая тень от детали на каменном полу внизу (y = -5.2)
          o.castShadow = true;
          o.receiveShadow = true;
          const g = o.geometry;
          if (g && g.attributes && g.attributes.uv && !g.attributes.uv2) {
            g.setAttribute('uv2', g.attributes.uv);
          }
        });
        // Мягкие светящиеся частицы нервных импульсов со шлейфом (пул)
        if (this.impulsePool) this.impulsePool.dispose();
        const R = 1.9;
        this.impulseCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, -R * 1.05, R * 0.15),
          new THREE.Vector3(R * 0.72, -R * 0.35, R * 0.55),
          new THREE.Vector3(-R * 0.62, R * 0.42, -R * 0.52),
          new THREE.Vector3(0, R * 1.05, -R * 0.12)
        ]);
        this.impulsePool = new ImpulsePool(this.modelGroup, { max: 10, trailLen: 8, size: 0.17 });
        this._impAcc = 0;
        // ЖЁСТКИЙ СБРОС КАМЕРЫ ДО ПЕРВОГО КАДРА: каждая новая деталь открывается
        // строго по центру (0,0,0) в эталонном стартовом масштабе и сразу готова
        // к вращению/зуму — без смещений от прошлых сессий взаимодействия.
        if (this.controls) {
          this.controls.modelGroup = this.modelGroup;
          this.controls.target.set(0, 0, 0);
          this.controls.panLimit = 0;
          this.controls.minRadius = 4.5;
          this.controls.maxRadius = 11.5;
          // Домашняя поза новой детали: строго по центру, эталонный масштаб
          this.controls._homeTheta = 0.62;
          this.controls._homePhi = 1.15;
          this.controls._homeRadius = 7.2;
          this.controls.panLimit = 0;
          this.controls._moved = 0;
          this.controls.reset();
          this.controls.theta = 0.62;
          this.controls.phi = 1.15;
          this.controls.radius = 7.2;
          this.controls.targetRadius = 7.2;
          this.controls.velTheta = 0;
          this.controls.velPhi = 0;
          if (this.camera3) this.controls.apply(this.camera3);
        }
        // Глазное яблоко читается только с передней полусферы: смотрим на
        // роговицу/радужку, а не на боковую стенку склеры.
        if (spec.family === 'eyeball_full' && this.controls) {
          this.controls._homeTheta = 1.42;
          this.controls._homePhi = 1.36;
          this.controls._homeRadius = 6.6;
          this.controls.theta = 1.42;
          this.controls.phi = 1.36;
          this.controls.radius = 6.6;
          this.controls.targetRadius = 6.6;
          this.controls.velTheta = 0; this.controls.velPhi = 0;
          if (this.camera3) this.controls.apply(this.camera3);
        }
        this.explodeTarget = 0; this.explodeT = 0;
        this.time = 0;
        this._lastW = this._lastH = -1;
        this.resize();
      }

      close() {
        this.disposeDetail();
        this._disposeCaches();
        this._lastW = this._lastH = -1;
      }

      // Материалы и процедурные текстуры детали не переживают закрытие:
      // при следующем открытии они строятся заново, GPU-память не копится.
      _disposeCaches() {
        const seenTex = new Set();
        if (this._matCache) {
          this._matCache.forEach((m) => { if (m) m.dispose(); });
          this._matCache.clear();
        }
        [this._texCache, this._fiberCache].forEach((cache) => {
          if (!cache) return;
          cache.forEach((t) => {
            if (t && t.isTexture && !seenTex.has(t)) { seenTex.add(t); t.dispose(); }
          });
          cache.clear();
        });
      }

      disposeDetail() {
        if (this.impulsePool) { this.impulsePool.dispose(); this.impulsePool = null; }
        // ВАЖНО: деталь добавляется в this.modelGroup (а не прямо в сцену), поэтому
        // scene3D.remove(this.detail) её не находил — старые слои оставались в памяти
        // и наслаивались поверх следующей детали. Чистим всю иерархию контейнера.
        if (this.modelGroup) {
          while (this.modelGroup.children.length > 0) {
            const obj = this.modelGroup.children[0];
            obj.traverse(child => {
              if (!child.isMesh) return;
              if (child.geometry) child.geometry.dispose();
              if (child.material) {
                const mats = Array.isArray(child.material) ? child.material : [child.material];
                mats.forEach(m => { if (m && !m.__pooled) m.dispose(); });
              }
            });
            this.modelGroup.remove(obj);
          }
          this.modelGroup.position.set(0, 0, 0);
          this.modelGroup.rotation.set(0, 0, 0);
        }
        this.detail = null;
        this.parts = [];
        this.labels = [];
        if (this.labelsBox) this.labelsBox.innerHTML = '';
        if (this.leadersSvg) this.leadersSvg.innerHTML = '';
      }

      toggleExplode() {
        this.explodeTarget = this.explodeTarget > 0.5 ? 0 : 1;
        const on = this.explodeTarget > 0.5;
        this.fitExplodeCamera(on);
        return on;
      }

      // Раскладка слоёв сеткой. Раньше все части ставились в один ряд с шагом
      // 0.6 — крупные оболочки роговицы/сетчатки перекрывали друг друга и
      // превращались в «кашу». Теперь считаем реальные габариты каждой части,
      // подбираем число колонок под пропорции экрана и при необходимости
      // слегка уменьшаем детали. Между ячейками всегда остаётся зазор.
      layoutExplode() {
        if (!this.detail || !this.parts.length) return;
        const k = this.detail.scale.x || 1;
        const items = [];
        this.parts.forEach((part, i) => {
          const home = part.userData.home || part.position.clone();
          // Габариты и смещение bbox меряем один раз, пока деталь собрана.
          // При повторной раскладке (поворот телефона) берём кэш: иначе
          // Box3 прочитает уже разнесённые и уменьшенные слои.
          let base = part.userData.isoBase;
          if (!base) {
            this.detail.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(part);
            if (box.isEmpty()) return;
            const size = box.getSize(new THREE.Vector3());
            const center = box.getCenter(new THREE.Vector3());
            // 8 углов bbox в локальных координатах части: по ним дешево
            // считаем экранный силуэт (верх/центр) без Box3 каждый кадр.
            const inv = new THREE.Matrix4().copy(part.matrixWorld).invert();
            const corners = [];
            for (const cx of [box.min.x, box.max.x])
              for (const cy of [box.min.y, box.max.y])
                for (const cz of [box.min.z, box.max.z])
                  corners.push(new THREE.Vector3(cx, cy, cz).applyMatrix4(inv));
            base = {
              w: size.x / k,
              h: size.y / k,
              dx: (center.x - this.detail.position.x) / k - part.position.x,
              dy: (center.y - this.detail.position.y) / k - part.position.y,
              dz: (center.z - this.detail.position.z) / k - part.position.z,
              corners
            };
            part.userData.isoBase = base;
          }
          items.push({
            part, home, base, index: i,
            halfW: Math.max(0.055, base.w / 2),
            halfH: Math.max(0.05, base.h / 2)
          });
        });
        if (!items.length) return;

        const n = items.length;
        const maxW = items.reduce((m, it) => Math.max(m, it.halfW * 2), 0.2);
        const maxH = items.reduce((m, it) => Math.max(m, it.halfH * 2), 0.15);
        const aspect = Math.max(0.42, Math.min(2.4, (this.camera3 && this.camera3.aspect) || 1.6));
        const gapWorld = 0.9;
        const gap = gapWorld / k;
        // Доступная область в мировых единицах при максимальном отдалении.
        const targetH = 5.9;
        const targetW = targetH * aspect;
        const nominalCols = Math.max(1, Math.round(Math.sqrt(n * aspect)));

        // Перебираем сетки: максимизируем масштаб деталей, при равном
        // масштабе предпочитаем пропорции, близкие к экрану.
        let best = null;
        for (let cols = 1; cols <= n; cols++) {
          const rows = Math.ceil(n / cols);
          const contentW = cols * maxW + (cols - 1) * gap;
          const contentH = rows * maxH + (rows - 1) * gap;
          const rawS = Math.min(1, targetW / contentW, targetH / contentH);
          const s = Math.max(0.3, rawS);
          const ratio = contentW / Math.max(0.001, contentH);
          const rank = s * 2 - Math.abs(ratio - aspect) * 0.08;
          const prefer = cols === nominalCols ? 0.004 : 0;
          if (!best || rank + prefer > best.rank + 0.004) {
            best = { cols, rows, s, rank: rank + prefer };
          }
        }
        const cols = best.cols;
        const rows = best.rows;
        const s = best.s;
        const cellW = maxW * s + gap;
        const cellH = maxH * s + gap;
        const totalW = cols * maxW * s + (cols - 1) * gap;
        const totalH = rows * maxH * s + (rows - 1) * gap;
        const offX = -this.detail.position.x / k;
        const offY = -this.detail.position.y / k;
        const offZ = -this.detail.position.z / k;
        // Чуть опускаем сетку: верхний ряд подписей не должен залезать
        // под заголовок детали и верхнюю карточку.
        const dropY = 0.55 / k;

        items.forEach((it, i) => {
          const row = Math.floor(i / cols);
          const col = i % cols;
          const rowCount = Math.min(cols, n - row * cols);
          const targetX = (col - (rowCount - 1) / 2) * cellW;
          const targetY = ((rows - 1) / 2 - row) * cellH - dropY;
          it.part.userData.explodeX = offX + targetX - it.base.dx;
          it.part.userData.explodeY = offY + targetY - it.base.dy;
          it.part.userData.explodeZ = offZ - it.base.dz;
          it.part.userData.explodeHalfH = it.halfH;
          // Смещение центра bbox относительно origin части: без него
          // подпись привязывается к низу купола, а не к его верхней кромке.
          it.part.userData.explodeCenterX = it.base.dx;
          it.part.userData.explodeCenterY = it.base.dy;
          it.part.userData.explodeScale = s;
          it.part.userData.explodeRow = row;
        });
        this._explodeSpanWorld = totalW * k;
        this._explodeSpanH = totalH * k;
        if (this.renderer && this.renderer.shadowMap) this.renderer.shadowMap.needsUpdate = true;
      }

      // Камера: радиус подстраивается под ширину И высоту сетки (4.5 … 11.5).
      // Панорама не используется — камера всегда смотрит строго в (0, 0, 0).
      fitExplodeCamera(on) {
        if (!this.controls) return;
        const aspect = (this.camera3 && this.camera3.aspect) ? this.camera3.aspect : 1.6;
        const halfFov = ((this.controls.fov || 42) * Math.PI / 180) / 2;
        const tanH = Math.tan(halfFov);
        this.controls.panLimit = 0;
        this.controls.minRadius = 4.5;
        this.controls.maxRadius = 11.5;
        if (on) {
          const spanW = Math.max(2.4, this._explodeSpanWorld || 3);
          const spanH = Math.max(2.4, this._explodeSpanH || 3);
          // Запас по краям: сверху заголовок, снизу кнопки «Разобрать/Назад».
          const needW = ((spanW + 0.8) * 0.62) / (tanH * Math.max(0.6, aspect));
          const needH = ((spanH + 1.6) * 0.62) / tanH;
          this.controls.targetRadius = Math.max(8.4, Math.min(11.5, Math.max(needW, needH)));
          // При взгляде сверху нижние ряды прячутся за верхними — для
          // разнесённой сетки смотрим почти горизонтально, чтобы силуэты
          // слоёв не перекрывались.
          this.controls.targetTheta = Math.PI / 2;  // камера по +Z: сетка читается слева направо
          this.controls.targetPhi = 1.42;
        } else {
          this.controls.targetRadius = 7.2;
          this.controls.targetTheta = 0.62;
          this.controls.targetPhi = 1.15;
        }
      }

      // ---------- КАДР: анимация раскладки/среза, камера, рендер ----------
      applyExplode(dt) {
        const dir = Math.sign(this.explodeTarget - this.explodeT);
        if (dir !== 0) {
          this.explodeT += dir * dt / 0.65; // раскладка за 650 мс (по ТЗ)
          if (this.explodeT > 1) this.explodeT = 1;
          if (this.explodeT < 0) this.explodeT = 0;
        }
        const t = this.explodeT;
        // easeInOutCubic
        const e = t <= 0 ? 0 : t >= 1 ? 1 : (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
        this.explodeE = e;
        const n = this.parts.length;
        this.parts.forEach((part, i) => {
          const home = part.userData.home;
          const tx = part.userData.explodeX !== undefined
            ? part.userData.explodeX
            : home.x + ((n - 1) / 2 - i) * 0.6;
          const ty = part.userData.explodeY !== undefined ? part.userData.explodeY : 0;
          const tz = part.userData.explodeZ !== undefined ? part.userData.explodeZ : 0;
          const bob = e > 0.02 ? Math.sin(this.time * 1.15 + i * 0.9) * 0.026 * e : 0;
          part.position.set(
            lerp(home.x, tx, e),
            lerp(home.y, ty, e) + bob,
            lerp(home.z, tz, e)
          );
          // Уменьшаем часть ровно настолько, чтобы сетка помещалась в кадр.
          const hs = part.userData.homeScale;
          if (hs) {
            const s = part.userData.explodeScale !== undefined ? part.userData.explodeScale : 1;
            const k = 1 + (s - 1) * e;
            part.scale.set(hs.x * k, hs.y * k, hs.z * k);
          }
        });
        // Тени пересчитываем только во время раскладки: сцена статична,
        // а карта теней 2048² — самая дорогая часть кадра изолятора.
        if (dir !== 0 && this.renderer && this.renderer.shadowMap) {
          this.renderer.shadowMap.needsUpdate = true;
        }
      }

      update(dt) {
        if (!this.ready || !this.renderer || !this.detail) return;
        // Дешёвая проверка (ранний выход при неизменных размерах), но она
        // ловит и первый кадр после показа stage, и поворот телефона.
        this.resize();
        dt = Math.min(dt || 1 / 60, 0.1);
        this.time += dt;
        this.applyExplode(dt);
        // Импульсные частицы: мягкое свечение со шлейфом вокруг детали
        if (this.impulsePool && this.impulseCurve) {
          this._impAcc = (this._impAcc || 0) + dt;
          if (this._impAcc > 0.85) {
            this._impAcc = 0;
            this.impulsePool.spawn(this.impulseCurve, { color: 0x66e0ff, speed: 0.34 });
          }
          this.impulsePool.update(dt);
        }
        // Возврат панорамы к центру: при разборке и при отдалении камеры
        // деталь плавно съезжает обратно в (0,0,0) — никакого «сползания».
        if (this.modelGroup) {
          const zoomedOut = this.controls && this.controls.targetRadius > 8.0;
          const exploded = this.explodeT > 0.01;
          if (zoomedOut || exploded) {
            const a = 1 - Math.exp(-Math.max(dt, 1e-4) * 5.5);
            this.modelGroup.position.x += (0 - this.modelGroup.position.x) * a;
            this.modelGroup.position.y += (0 - this.modelGroup.position.y) * a;
            this.modelGroup.position.z += (0 - this.modelGroup.position.z) * a;
          }
        }
        // Камера: эталонное управление 1:1 (орбита вокруг (0,0,0) + панорама modelGroup)
        if (this.controls) {
          this.controls.update(dt);
          this.controls.apply(this.camera3);
        }
        this.updateLabels();
        this.renderer.render(this.scene3D, this.camera3);
      }

      resize() {
        if (!this.renderer || !this.camera3) return;
        const W = this.canvas.clientWidth || 1200;
        const H = this.canvas.clientHeight || 800;
        if (W === this._lastW && H === this._lastH) return;
        this._lastW = W; this._lastH = H;
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobilePerf() ? 1.5 : 1.75));
        this.renderer.setSize(W, H, false);
        const prevAspect = this.camera3.aspect;
        this.camera3.aspect = W / H;
        // Камера смотрит строго в центр (0,0,0): никаких view offset,
        // иначе при разборке крупный внешний сегмент перекашивал ряд слоёв.
        if (this.camera3.clearViewOffset) this.camera3.clearViewOffset();
        this.camera3.updateProjectionMatrix();
        // Планшет/телефон/поворот экрана: пересобираем сетку под новый aspect,
        // иначе после первого resize слои снова наезжают друг на друга.
        if (this.parts && this.parts.length && Math.abs(prevAspect - this.camera3.aspect) > 0.01) {
          this.layoutExplode();
          this.fitExplodeCamera(this.explodeTarget > 0.5);
        }
      }
    }


    // --- 7e. M6: ПРАКТИКУМ (9 ИНТЕРАКТИВНЫХ ОПЫТОВ) ---
    // Панель выбора опыта + инфо-панель (3 подвкладки) + живая 2D-симуляция в центре Canvas.
    // Симуляции Опытов 1–4 — точные физико-физиологические модели.
    class PracticumModule extends BaseVisualModule {
      constructor(state) {
        super(state);
        this.time = 0;
        this.activeExperiment = 1;
        this.activeTab = 'inventory';
        this._stage = { x: 0, y: 0, w: 0, h: 0 };
        this._pointer = { x: 0, y: 0, down: false };
        this._wired = false;
        this._dragId = null;
        this._htmlInputs = {};
        this._htmlVals = {};
        this.controlsList = [];
        this.sim = this.defaultSim();
        this.experiments = this.buildExperiments();
      }

      defaultSim() {
        return {
          // E1 Mariotte
          e1Dist: 50,
          e1Drag: false,
          // E2 Hole in hand (no hands)
          e2Focus: 0.2,    // 0=near, 1=far
          // E3 Purkinje
          e3LightX: 0.28,
          e3LightY: 0.5,
          e3LightOn: false,
          e3PupilL: 7.0,
          e3PupilR: 7.0,
          e3Signal: 0,
          e3Lux: 700,
          // E4 Afterimage
          e4Color: 'red',  // red|green|blue
          e4Phase: 'fix',  // fix|white
          e4Timer: 30,
          e4Running: false,
          e4Boost: false,
          e4Deplete: { L: 0, M: 0, S: 0 },
          e4Phantom: 0,
          // E5 Troxler
          e5Hold: false,
          e5HoldT: 0,
          e5Fade: 1,
          e5Micro: 0,
          e5Spikes: 1,
          // E6 Sausage (no hands)
          e6Gap: 1.75,
          e6Focus: 0.8,
          // E7 Peripheral color
          e7Angle: 90,
          e7Color: 'red',
          e7Dragging: false,
          // E8 Thaumatrope
          e8Speed: 2,
          e8Angle: 0,
          // E9 Amsler
          e9Xray: false,
        };
      }

      onEnter() {
        const layout = document.getElementById('practicum-layout');
        if (layout) layout.classList.add('active');
        const pip = document.getElementById('module6-pip');
        if (pip) pip.classList.add('hidden');
        const hudHint = document.querySelector('.hud-controls-hint');
        if (hudHint) hudHint.classList.add('m6-hidden');
        this.ensureWiring();
        this.buildList();
        this.selectExperiment(this.activeExperiment, true);
        this.setTab(this.activeTab, true);
      }

      onExit() {
        const layout = document.getElementById('practicum-layout');
        if (layout) layout.classList.remove('active');
        const pip = document.getElementById('module6-pip');
        if (pip) pip.classList.add('hidden');
        const hudHint = document.querySelector('.hud-controls-hint');
        if (hudHint) hudHint.classList.remove('m6-hidden');
        this._dragId = null;
        this._pointer.down = false;
        this.sim.e5Hold = false;
      }

      ensureWiring() {
        if (this._wired) return;
        this._wired = true;
        document.querySelectorAll('#practicum-tabs .practicum-tab').forEach(btn => {
          btn.addEventListener('click', () => this.setTab(btn.dataset.ptab));
        });
        const run = document.getElementById('btn-practicum-run');
        if (run) run.addEventListener('click', () => this.runExperiment());
        const expand = document.getElementById('btn-pip-m6');
        if (expand) expand.addEventListener('click', () => {
          const pip = document.getElementById('module6-pip');
          if (!pip) return;
          const on = pip.classList.toggle('pip-expanded');
          expand.textContent = on ? '⤡' : '⤢';
        });
      }

      buildList() {
        const box = document.getElementById('practicum-list');
        if (!box) return;
        box.innerHTML = '<div class="practicum-list-title">🧪 Практикум · 9 опытов</div>';
        this.experiments.forEach(exp => {
          const item = document.createElement('button');
          item.className = 'practicum-item' + (exp.id === this.activeExperiment ? ' active' : '');
          item.innerHTML = '<span class="num">' + exp.id + '</span><span>' + exp.short + '</span>';
          item.addEventListener('click', () => this.selectExperiment(exp.id));
          box.appendChild(item);
        });
      }

      selectExperiment(id, quiet) {
        const found = this.experiments.some(e => e.id === id);
        this.activeExperiment = found ? id : 1;
        this._dragId = null;
        this._pointer.down = false;
        const keep = { e2Focus: this.sim.e2Focus };
        const d = this.defaultSim();
        // preserve nothing except fresh defaults - clean state per experiment
        this.sim = d;
        this.setupControls();
        this.buildList();
        this.renderPanel();
        const runLabel = document.getElementById('practicum-run-label');
        const exp = this.experiments.find(e => e.id === this.activeExperiment);
        if (runLabel && exp) runLabel.textContent = exp.runLabel || '▶ Запустить';
      }

      setTab(tab) {
        this.activeTab = tab || 'inventory';
        document.querySelectorAll('#practicum-tabs .practicum-tab').forEach(b => {
          b.classList.toggle('active', b.dataset.ptab === this.activeTab);
        });
        this.renderPanel();
      }

      renderPanel() {
        const exp = this.experiments.find(e => e.id === this.activeExperiment) || this.experiments[0];
        const title = document.getElementById('practicum-title');
        const sub = document.getElementById('practicum-subtitle');
        const body = document.getElementById('practicum-body');
        const runLabel = document.getElementById('practicum-run-label');
        const hint = document.getElementById('practicum-hint');
        if (title) title.textContent = 'Опыт ' + exp.id + ' · ' + exp.title;
        if (sub) sub.textContent = exp.subtitle;
        if (hint) hint.innerHTML = '<span>🎮 <strong>' + exp.title + '</strong> — ' + exp.stageHint + '</span>';
        if (runLabel) runLabel.textContent = exp.runLabel || '▶ Запустить';
        if (!body) return;
        if (this.activeTab === 'inventory') {
          body.innerHTML =
            '<h4>📋 Инвентарь</h4>' +
            '<div>' + exp.inventory.map(x => '<span class="inv-pill">' + x + '</span>').join('') + '</div>' +
            '<h4>Пошаговая инструкция</h4><ol>' + exp.instruction.map(s => '<li>' + s + '</li>').join('') + '</ol>' +
            '<p style="color:var(--text-dim); font-size:11px;"><em>💡 ' + (exp.tip || '') + '</em></p>';
        } else if (this.activeTab === 'effect') {
          body.innerHTML =
            '<h4>👁 Физиологический эффект</h4>' + exp.effect +
            '<h4>Что воспринимает наблюдатель</h4><ul>' + exp.perception.map(s => '<li>' + s + '</li>').join('') + '</ul>';
        } else {
          body.innerHTML =
            '<h4>🔬 Нейрофизиология</h4>' +
            exp.neuro.map(n => '<div class="layer-row"><div class="idx">' + n.i + '</div><div class="txt"><b>' + n.t + ':</b> ' + n.d + '</div></div>').join('') +
            '<p style="color:var(--text-dim); font-size:11px; margin-top:12px;">' + (exp.neuroNote || '') + '</p>';
        }
      }

      buildExperiments() {
        return [
          {
            id: 1, short: 'Слепое пятно Мариотта', title: 'Слепое пятно Мариотта',
            subtitle: 'Диск зрительного нерва · перцептивное заполнение',
            stageHint: 'перетаскивайте лист по дистанции 50 → 20 см и следите за лучами на схеме глаза',
            runLabel: '▶ Авто-приближение',
            inventory: ['Лист с крестиком и кружком', 'Линейка 50 см', 'Правый глаз (левый закрыт)'],
            instruction: [
              'Закройте <b>левый глаз</b> и фиксируйте взгляд правым на <b>крестике</b>.',
              'Медленно приближайте лист с <b>50 см до 20 см</b>.',
              'В зоне <b>25–30 см</b> кружок попадает на диск зрительного нерва и исчезает.',
              'Мозг заполняет место кружка белым фоном листа — это перцептивное заполнение.'
            ],
            tip: 'Не переводите взгляд с крестика — иначе кружок снова попадёт на рецепторы.',
            effect: '<p>Диск зрительного нерва — зона выхода аксонов ганглиозных клеток. В ней <strong>нет фоторецепторов</strong>, поэтому световой сигнал не превращается в нервный импульс. Кора V1/V2 достраивает недостающий участок по окружающему контексту (filling-in).</p>',
            perception: ['Кружок виден на 50 см', 'В районе 25–30 см кружок исчезает', 'Фон остаётся белым — «дыры» не видно', 'Дальше 25 см кружок снова появляется'],
            neuro: [
              { i:'1', t:'Фовеа', d:'Изображение крестика проецируется на центральную ямку — максимальная плотность колбочек.' },
              { i:'2', t:'Диск зрительного нерва', d:'Луч от кружка попадает на blind spot: 0 палочек, 0 колбочек, 0 спайков.' },
              { i:'3', t:'Зрительный нерв', d:'Импульс от кружка не генерируется — на осциллограмме нерва провал.' },
              { i:'4', t:'Кора V1/V2', d:'Перцептивное заполнение: нейроны интерполируют белый фон по краям.' }
            ],
            neuroNote: 'Слепое пятно есть у каждого глаза, но бинокулярно поля перекрываются.'
          },
          {
            id: 2, short: '«Дыра в ладони» (оптика)', title: '«Дыра в ладони»',
            subtitle: 'Бинокулярная фузия · параллельные оптические оси',
            stageHint: 'двигайте ползунок фокуса/фузии: вдаль — оси параллельны, хрусталики плоские, окно фузии открыто',
            runLabel: '⟷ Переключить фокус',
            inventory: ['Экран-преграда с сеткой (левый канал)', 'Оптическая трубка/дальний фон (правый канал)', 'Регулятор фокуса/фузии'],
            instruction: [
              'Левый глаз смотрит на <b>экран-преграду с сеткой</b>, правый — через <b>оптическую трубку</b> на дальний фон.',
              'Медленно переводите фокус <b>вдаль</b> ползунком фузии.',
              'Оптические оси становятся <b>параллельными</b>, хрусталики уплощаются.',
              'В зоне перекрытия каналов открывается <b>окно бинокулярной фузии</b> — «дыра» в преграде.'
            ],
            tip: 'Никаких рук на схеме: только оптические каналы, глаза и зона фузии.',
            effect: '<p>При переводе взгляда вдаль цилиарная мышца расслабляется, цинновы связки натягиваются, хрусталик <strong>уплощается</strong>. Зрительные оси становятся почти параллельными, и мозг объединяет два разных изображения в одну перцептивную сцену — бинокулярную фузию.</p>',
            perception: ['При ближнем фокусе видны два раздельных канала', 'При фокусе вдаль изображения накладываются', 'В перекрытии возникает устойчивое «окно» сквозь сетку'],
            neuro: [
              { i:'1', t:'Аккомодация', d:'Дальний фокус: хрусталик плоский, оптическая сила минимальна.' },
              { i:'2', t:'Вергенция', d:'Оси глаз параллельны — минимальная конвергенция.' },
              { i:'3', t:'Бинокулярная фузия', d:'V1 объединяет сигналы от двух сетчаток в единый перцепт в зоне перекрытия.' }
            ],
            neuroNote: 'Это чисто оптическая демонстрация бинокулярного соперничества/фузии без рук и лица.'
          },
          {
            id: 3, short: 'Рефлекс Пуркине', title: 'Зрачковый рефлекс Пуркине',
            subtitle: 'Прямой и содружественный световой рефлекс',
            stageHint: 'перетаскивайте фонарик к левому или правому глазу — оба зрачка сужаются синхронно',
            runLabel: '💡 Вспышка света',
            inventory: ['Фонарик (перетаскиваемый)', 'Два глаза с перегородкой', 'Схема дуги рефлекса'],
            instruction: [
              'Перетащите <b>фонарик</b> к одному из глаз.',
              'Свет активирует <b>ipRGC (меланопсин)</b> на сетчатке.',
              'Сигнал идёт в <b>претектальную область</b>, затем в оба <b>ядра Эдингера–Вестфаля</b>.',
              'По <b>CN III</b> команда приходит к сфинктерам — оба зрачка сужаются с 7.0 до 2.5 мм.'
            ],
            tip: 'Даже при освещении одного глаза второй сужается — это содружественный рефлекс.',
            effect: '<p>Световой зрачковый рефлекс — парасимпатическая дуга: сетчатка → претектум → оба ядра Эдингера–Вестфаля → ганглии → n. III → m. sphincter pupillae. Перекрёст в претектуме обеспечивает <strong>одновременный</strong> прямой и содружественный ответ.</p>',
            perception: ['Освещённый глаз сужается сразу (прямой рефлекс)', 'Второй глаз сужается одновременно (содружественный)', 'При убирании света оба зрачка медленно расширяются'],
            neuro: [
              { i:'1', t:'ipRGC', d:'Меланопсин-содержащие ганглиозные клетки детектируют освещённость.' },
              { i:'2', t:'Претектум', d:'Сигнал распределяется на оба ядра Эдингера–Вестфаля.' },
              { i:'3', t:'Эдингера–Вестфаль', d:'Парасимпатические преганглионарные нейроны активируются билатерально.' },
              { i:'4', t:'CN III', d:'Короткие цилиарные нервы вызывают сокращение сфинктера зрачка.' }
            ],
            neuroNote: 'В норме прямой и содружественный ответы симметричны.'
          },
          {
            id: 4, short: 'Последовательный образ', title: 'Последовательный цветовой образ',
            subtitle: 'Истощение L/M/S-пигментов · комплементарный фантом',
            stageHint: 'выберите цвет, запустите фиксацию 30 с (или ускорьте), затем наблюдайте фантом на белом фоне',
            runLabel: '▶ Старт фиксации',
            inventory: ['Цветовой стимул (R/G/B)', 'Таймер 30 с', 'Индикаторы истощения L/M/S', 'Белый фон'],
            instruction: [
              'Выберите цвет стимула: <b>Красный, Зелёный или Синий</b>.',
              'Фиксируйте взгляд на крестике <b>30 секунд</b> (есть кнопка ускорения).',
              'Наблюдайте на схеме сетчатки падение соответствующего пигмента.',
              'После перехода на белый фон появляется <b>комплементарный фантом</b>, который тает по мере ресинтеза.'
            ],
            tip: 'Красный утомляет L-колбочки → фантом циановый; зелёный → пурпурный; синий → жёлтый.',
            effect: '<p>Длительная стимуляция истощает фотопигмент соответствующих колбочек. При переключении на белый свет ослабленный канал даёт меньший вклад, и оппонентная система воспринимает <strong>комплементарный цвет</strong>. Ресинтез пигмента в RPE постепенно восстанавливает баланс.</p>',
            perception: ['Во время фиксации цвет кажется насыщенным', 'На белом фоне возникает фантом комплементарного цвета', 'Фантом постепенно бледнеет и исчезает'],
            neuro: [
              { i:'1', t:'L/M/S колбочки', d:'Избирательное истощение иодопсинов в зависимости от длины волны.' },
              { i:'2', t:'Оппонентные каналы', d:'L-M и S-(L+M) каналы дают сдвиг баланса после адаптации.' },
              { i:'3', t:'RPE', d:'Ресинтез 11-цис-ретиналя восстанавливает чувствительность.' }
            ],
            neuroNote: 'Последовательный образ — нормальное проявление адаптации фоторецепторов.'
          },
          {
            id: 5, short: 'Эффект Трокслера', title: 'Эффект Трокслера',
            subtitle: 'Периферическая сенсорная адаптация · микросаккады',
            stageHint: 'удерживайте фиксацию на крестике — периферические пятна растворятся; отпустите — микросаккада вернёт их',
            runLabel: '● Удерживать фиксацию',
            inventory: ['Центральный крестик фиксации', '4 пастельных пятна на периферии', 'Схема сетчатки со спайками'],
            instruction: [
              'Нажмите и удерживайте <b>кнопку фиксации</b> (или зажмите указатель на крестике).',
              'Не переводите взгляд — через <b>~15 секунд</b> периферические пятна растворяются.',
              'На схеме сетчатки спайки периферических рецепторов затухают.',
              'Отпустите или сдвиньте взгляд — <b>микросаккада</b> вернёт пятна.'
            ],
            tip: 'Центральный крестик остаётся видимым: фовеа постоянно обновляется микродвижениями.',
            effect: '<p>При строгой фиксации неизменный периферический стимул перестаёт вызывать ответ — нейроны адаптируются. <strong>Микросаккады</strong> обычно обновляют образ; при их подавлении фиксацией периферия «исчезает».</p>',
            perception: ['Сначала видны все 4 пятна', 'При фиксации они плавно бледнеют и растворяются', 'Любой сдвиг взгляда мгновенно возвращает пятна'],
            neuro: [
              { i:'1', t:'Периферические ганглиозные клетки', d:'Снижают частоту спайков при неизменном стимуле.' },
              { i:'2', t:'Фовеа', d:'Центр сохраняет чувствительность благодаря микродвижениям.' },
              { i:'3', t:'Микросаккада', d:'Резкий сдвиг изображения по сетчатке перезапускает ответ.' }
            ],
            neuroNote: 'Эффект Трокслера демонстрирует важность смены стимуляции для восприятия.'
          },
          {
            id: 6, short: 'Иллюзия сосиски', title: 'Иллюзия сосиски',
            subtitle: 'Бинокулярная диспарантность · фантомный цилиндр',
            stageHint: 'меняйте зазор между стержнями и фокус вдаль — между ними появится фантомный цилиндр',
            runLabel: '⟷ Переключить фокус вдаль/близь',
            inventory: ['Два вертикальных лабораторных стержня-маркера', 'Ползунок зазора 1.5–2.0 см', 'Ползунок дистанции фокуса', 'Вид сверху на два глаза'],
            instruction: [
              'Два <b>вертикальных стержня-маркера</b> расположены перед глазами с зазором 1.5–2.0 см.',
              'Переведите фокус <b>вдаль</b> за стержни.',
              'Хрусталики уплощаются, зрительные оси расходятся.',
              'Образы стержней падают на <b>диспаратные точки сетчаток</b>, и между ними возникает фантомный цилиндр.'
            ],
            tip: 'Никаких пальцев и рук — только лабораторные стержни и оптическая схема.',
            effect: '<p>При фокусировке за плоскость стержней каждый глаз видит свой стержень смещённым. Мозг объединяет перекрывающиеся половины в единый <strong>фантомный объект</strong> — «сосиску» между маркерами.</p>',
            perception: ['При ближнем фокусе видны два отдельных стержня', 'При дальнем фокусе между ними появляется фантомный цилиндр', 'Изменение зазора меняет ширину фантома'],
            neuro: [
              { i:'1', t:'Диспарантность', d:'Разные проекции на левую и правую сетчатки из-за межзрачкового расстояния.' },
              { i:'2', t:'Бинокулярная фузия', d:'V1 пытается совместить несовпадающие образы, создавая иллюзорный объект.' },
              { i:'3', t:'Аккомодация', d:'Фокус вдаль уплощает хрусталик и усиливает расхождение осей.' }
            ],
            neuroNote: 'Иллюзия возникает только при бинокулярном зрении.'
          },
          {
            id: 7, short: 'Периферическое цветовое зрение', title: 'Периферическое цветовое зрение',
            subtitle: 'Палочки на периферии · колбочки в макуле',
            stageHint: 'двигайте маркер по дуге 90°→0° и переключайте цвет — наблюдайте пороги обнаружения',
            runLabel: '▶ Авто-движение маркера',
            inventory: ['Дуга периметра 90°→0°', 'Цветовой маркер (R/G/B/Y)', 'Схема сетчатки (палочки→колбочки)'],
            instruction: [
              'Выберите цвет маркера: <b>Красный / Зелёный / Синий / Жёлтый</b>.',
              'Медленно ведите маркер от <b>90° к 0°</b> (к центру взгляда).',
              '90°–60°: видно размытое серое пятно (палочки).',
              '60°–30°: появляется контур, но цвет ещё неясен.',
              '30°–0°: цвет распознаётся; <b>синий и жёлтый раньше</b> красного и зелёного.'
            ],
            tip: 'Фиксируйте взгляд на центральной точке — маркер должен оставаться периферическим стимулом.',
            effect: '<p>Плотность колбочек падает от фовеа к периферии, а палочки доминируют. Поэтому периферия чувствительна к движению и яркости, но <strong>плохо различает цвет</strong>. Пороги распознавания цвета зависят от типа колбочек и длины волны.</p>',
            perception: ['Крайняя периферия — только серое пятно', 'Ближе к центру появляется форма', 'Вблизи центра цвет становится узнаваемым'],
            neuro: [
              { i:'1', t:'Палочки', d:'Высокая чувствительность, нет цветового кодирования, доминируют на периферии.' },
              { i:'2', t:'Колбочки S/M/L', d:'Концентрируются в макуле; обеспечивают цвет и детализацию.' },
              { i:'3', t:'Ганглиозные клетки', d:'На периферии высокая конвергенция — теряется пространственная и цветовая точность.' }
            ],
            neuroNote: 'Синий/жёлтый часто распознаются раньше из-за распределения S-колбочек и оппонентных каналов.'
          },
          {
            id: 8, short: 'Тауматроп / инерция зрения', title: 'Тауматроп',
            subtitle: 'Инерция зрения · критическая частота слияния',
            stageHint: 'увеличивайте скорость вращения диска 1–25 об/с — выше 12–15 об/с образы сольются',
            runLabel: '▶ Вращать диск',
            inventory: ['Двусторонний диск (птичка / клетка)', 'Регулятор скорости 1–25 об/с', 'Индикатор персистенции 50–100 мс'],
            instruction: [
              'На одной стороне диска — <b>птичка</b>, на другой — <b>клетка</b>.',
              'Увеличивайте скорость вращения регулятором.',
              'Следите за индикатором <b>персистенции фоторецепторов</b> (50–100 мс).',
              'Выше <b>12–15 об/с</b> образы сливаются — птичка «оказывается» в клетке.'
            ],
            tip: 'Слияние зависит от яркости, контраста и области сетчатки, но 12–15 об/с — типичный порог.',
            effect: '<p>Фоторецепторы и последующие нейроны сохраняют ответ некоторое время после исчезновения стимула — <strong>персистенция</strong>. Если следующий кадр приходит раньше затухания следа, мозг воспринимает непрерывную картину.</p>',
            perception: ['На низкой скорости видны чередующиеся стороны', 'На средней — мерцание', 'Выше CFF — стабильная объединённая сцена'],
            neuro: [
              { i:'1', t:'Фоторецепторы', d:'Временная инерция фотохимического и электрического ответа 50–100 мс.' },
              { i:'2', t:'Биполярные/ганглиозные клетки', d:'Временная фильтрация сигнала формирует порог слияния мельканий.' },
              { i:'3', t:'Кора', d:'Интеграция последовательных образов в единый перцепт.' }
            ],
            neuroNote: 'Тауматроп — простая демонстрация принципа кино и анимации.'
          },
          {
            id: 9, short: 'Сетка Амслера / fovea', title: 'Сетка Амслера и fovea centralis',
            subtitle: '10 слоёв сетчатки · прямой доступ света к колбочкам',
            stageHint: 'фиксируйте центр сетки; переключайте рентген-проекцию 10 слоёв сетчатки и 1:1:1 путь сигнала',
            runLabel: '🔬 Переключить X-Ray слои',
            inventory: ['Сетка Амслера 10×10 см', 'Центральная точка фиксации', 'X-Ray проекция 10 слоёв сетчатки'],
            instruction: [
              'Фиксируйте взгляд на <b>центральной точке</b> сетки Амслера.',
              'Включите <b>X-Ray проекцию</b> 10 слоёв сетчатки.',
              'В fovea внутренние слои (10-й → 3-й) <b>раздвинуты</b>, свет падает прямо на колбочки (2-й слой).',
              'Наблюдайте путь сигнала <b>1 колбочка → 1 биполярная → 1 ганглиозная</b> (1:1:1).'
            ],
            tip: 'В учебной модели сетка демонстрирует принцип фиксации; клиническая интерпретация искажений здесь не даётся.',
            effect: '<p>Fovea centralis обеспечивает максимальную остроту зрения: внутренние слои смещены в сторону, уменьшая рассеяние света. Высокая плотность колбочек и почти <strong>один-к-одному</strong> связь с биполярными и ганглиозными клетками дают детальное пространственное разрешение.</p>',
            perception: ['Центр сетки виден максимально чётко', 'Периферия сетки менее детальна', 'В X-Ray видно, как свет напрямую достигает колбочек в ямке'],
            neuro: [
              { i:'1', t:'Слои 10→3', d:'В fovea раздвинуты, образуя ямку и уменьшая оптические помехи.' },
              { i:'2', t:'Слой 2 (колбочки)', d:'Плотная упаковка колбочек, прямой доступ света.' },
              { i:'3', t:'1:1:1', d:'Одна колбочка передаёт сигнал одной биполярной и одной ганглиозной клетке — высокая острота.' }
            ],
            neuroNote: 'Схема показывает физиологию fovea centralis без клинических диагнозов.'
          }
        ];
      }

      setupControls() {
        const id = this.activeExperiment;
        if (id === 1) {
          this.controlsList = [{ id: 'dist', label: 'Дистанция до листа', min: 20, max: 50, value: this.sim.e1Dist, unit: 'см', dec: 0 }];
        } else if (id === 2) {
          this.controlsList = [{ id: 'focus2', label: 'Фокус/фузия: близь ↔ вдаль', min: 0, max: 1, value: this.sim.e2Focus, unit: '', dec: 2, step: 0.01 }];
        } else if (id === 3) {
          this.controlsList = [{ id: 'lux3', label: 'Яркость фонарика', min: 100, max: 1000, value: 700, unit: 'лк', dec: 0, step: 50 }];
        } else if (id === 4) {
          this.controlsList = [];
        } else if (id === 5) {
          this.controlsList = [];
        } else if (id === 6) {
          this.controlsList = [
            { id: 'gap6', label: 'Зазор между стержнями', min: 1.5, max: 2.0, value: this.sim.e6Gap, unit: 'см', dec: 2, step: 0.05 },
            { id: 'focus6', label: 'Дистанция фокуса: близь ↔ вдаль', min: 0, max: 1, value: this.sim.e6Focus, unit: '', dec: 2, step: 0.01 }
          ];
        } else if (id === 7) {
          this.controlsList = [{ id: 'angle7', label: 'Позиция маркера на дуге', min: 0, max: 90, value: this.sim.e7Angle, unit: '°', dec: 0, step: 1 }];
        } else if (id === 8) {
          this.controlsList = [{ id: 'speed8', label: 'Скорость вращения', min: 1, max: 25, value: this.sim.e8Speed, unit: 'об/с', dec: 0, step: 1 }];
        } else if (id === 9) {
          this.controlsList = [];
        } else {
          this.controlsList = [];
        }
        this.renderHtmlControls();
      }

      renderHtmlControls() {
        const box = document.getElementById('practicum-controls');
        if (!box) return;
        box.innerHTML = '';
        this._htmlInputs = {};
        this._htmlVals = {};
        const self = this;
        const fmt = (c, v) => (c.dec ? Number(v).toFixed(c.dec) : Math.round(v)) + (c.unit ? ' ' + c.unit : '');
        this.controlsList.forEach(function (c) {
          const row = document.createElement('div');
          row.className = 'pc-row';
          const lab = document.createElement('label');
          lab.textContent = c.label;
          const inp = document.createElement('input');
          inp.type = 'range';
          inp.min = String(c.min); inp.max = String(c.max);
          inp.step = String(c.step || 0.01);
          inp.value = String(c.value);
          inp.setAttribute('aria-label', c.label);
          const val = document.createElement('span');
          val.className = 'pc-val';
          val.textContent = fmt(c, c.value);
          inp.addEventListener('input', function () {
            self._setControlValue(c.id, parseFloat(inp.value));
            val.textContent = fmt(c, parseFloat(inp.value));
          });
          self._htmlInputs[c.id] = inp;
          self._htmlVals[c.id] = { el: val, c: c };
          row.appendChild(lab); row.appendChild(inp); row.appendChild(val);
          box.appendChild(row);
        });
        const actions = this.actionButtons();
        if (actions.length) {
          const modes = document.createElement('div');
          modes.className = 'pc-modes';
          actions.forEach(function (a) {
            const b = document.createElement('button');
            b.className = 'pc-toggle' + (a.active ? ' active' : '');
            b.type = 'button';
            b.dataset.act = a.id;
            b.textContent = a.text;
            b.addEventListener('click', function () { self.onAction(a.id); });
            modes.appendChild(b);
          });
          box.appendChild(modes);
        }
      }

      actionButtons() {
        const s = this.sim;
        if (this.activeExperiment === 4) {
          return [
            { id: 'c-red', text: '🔴 Красный', active: s.e4Color === 'red' },
            { id: 'c-green', text: '🟢 Зелёный', active: s.e4Color === 'green' },
            { id: 'c-blue', text: '🔵 Синий', active: s.e4Color === 'blue' },
            { id: 'boost', text: '⏩ Ускорить ×6', active: s.e4Boost }
          ];
        }
        if (this.activeExperiment === 7) {
          return [
            { id: 'p-red', text: '🔴', active: s.e7Color === 'red' },
            { id: 'p-green', text: '🟢', active: s.e7Color === 'green' },
            { id: 'p-blue', text: '🔵', active: s.e7Color === 'blue' },
            { id: 'p-yellow', text: '🟡', active: s.e7Color === 'yellow' }
          ];
        }
        return [];
      }

      syncActionButtons() {
        const box = document.getElementById('practicum-controls');
        if (!box) return;
        box.querySelectorAll('.pc-toggle').forEach(function (b) {
          const act = b.dataset.act;
          b.classList.toggle('active', this.actionOn(act));
        }, this);
      }

      actionOn(act) {
        const s = this.sim;
        if (act === 'c-red') return s.e4Color === 'red';
        if (act === 'c-green') return s.e4Color === 'green';
        if (act === 'c-blue') return s.e4Color === 'blue';
        if (act === 'boost') return !!s.e4Boost;
        if (act === 'hold5') return !!s.e5Hold;
        if (act === 'p-red') return s.e7Color === 'red';
        if (act === 'p-green') return s.e7Color === 'green';
        if (act === 'p-blue') return s.e7Color === 'blue';
        if (act === 'p-yellow') return s.e7Color === 'yellow';
        if (act === 'xray9') return !!s.e9Xray;
        return false;
      }

      onAction(act) {
        const s = this.sim;
        const id = this.activeExperiment;
        if (id === 4) {
          if (act === 'c-red' || act === 'c-green' || act === 'c-blue') {
            s.e4Color = act.slice(2);
            s.e4Phase = 'fix'; s.e4Timer = 30; s.e4Running = false;
            s.e4Deplete = { L: 0, M: 0, S: 0 }; s.e4Phantom = 0;
            const rl = document.getElementById('practicum-run-label');
            if (rl) rl.textContent = '▶ Старт фиксации';
          }
          if (act === 'boost') s.e4Boost = !s.e4Boost;
        } else if (id === 5) {
          if (act === 'hold5') this.setHold(!s.e5Hold);
        } else if (id === 7) {
          if (act.indexOf('p-') === 0) s.e7Color = act.slice(2);
        } else if (id === 9) {
          if (act === 'xray9') s.e9Xray = !s.e9Xray;
        }
        this.syncActionButtons();
        this.renderPanel();
      }

      setHold(on) {
        const s = this.sim;
        s.e5Hold = !!on;
        if (!on) {
          if (s.e5HoldT > 2) s.e5Micro = 0.6;
          s.e5HoldT = 0;
        }
        this.syncActionButtons();
      }

      _setControlValue(id, v) {
        const c = this.controlsList.find(x => x.id === id);
        if (c) c.value = v;
        const s = this.sim;
        if (id === 'dist') { s.e1Dist = v; this._runActive = false; }
        if (id === 'focus2') s.e2Focus = v;
        if (id === 'lux3') s.e3Lux = v;
        if (id === 'gap6') s.e6Gap = v;
        if (id === 'focus6') s.e6Focus = v;
        if (id === 'angle7') s.e7Angle = v;
        if (id === 'speed8') s.e8Speed = v;
      }

      syncControl(id, value) {
        const c = this.controlsList.find(x => x.id === id);
        if (c) c.value = value;
        const inp = this._htmlInputs && this._htmlInputs[id];
        if (inp && document.activeElement !== inp) inp.value = String(value);
        const v = this._htmlVals && this._htmlVals[id];
        if (v && v.c) v.el.textContent = (v.c.dec ? Number(value).toFixed(v.c.dec) : Math.round(value)) + (v.c.unit ? ' ' + v.c.unit : '');
      }

      runExperiment() {
        const id = this.activeExperiment;
        const s = this.sim;
        let label = null;
        if (id === 1) { this._runActive = !this._runActive; label = this._runActive ? '⏸ Пауза' : '▶ Авто-приближение'; }
        else if (id === 2) { s.e2Focus = s.e2Focus > 0.5 ? 0.15 : 0.95; this.syncControl('focus2', s.e2Focus); label = s.e2Focus > 0.5 ? '⟷ Фокус ближе' : '⟷ Фокус вдаль'; }
        else if (id === 3) { s.e3Flash = 1; s.e3LightOn = true; label = '💡 Вспышка!'; }
        else if (id === 4) {
          if (s.e4Phase === 'white') { s.e4Phase = 'fix'; s.e4Timer = 30; s.e4Running = true; s.e4Deplete = {L:0,M:0,S:0}; s.e4Phantom = 0; label = '⏸ Фиксация...'; }
          else { s.e4Running = !s.e4Running; label = s.e4Running ? '⏸ Пауза фиксации' : '▶ Продолжить фиксацию'; }
        }
        else if (id === 5) { this.setHold(!s.e5Hold); label = s.e5Hold ? '⏸ Отпустить взгляд' : '● Держать фиксацию'; }
        else if (id === 6) { s.e6Focus = s.e6Focus > 0.5 ? 0.15 : 0.9; this.syncControl('focus6', s.e6Focus); label = s.e6Focus > 0.5 ? '⟷ Фокус ближе' : '⟷ Фокус вдаль'; }
        else if (id === 7) { this._runActive = !this._runActive; this._runDir = -1; label = this._runActive ? '⏸ Пауза' : '▶ Авто-движение маркера'; }
        else if (id === 8) { this._runActive = !this._runActive; label = this._runActive ? '⏸ Стоп' : '▶ Вращать диск'; }
        else if (id === 9) { s.e9Xray = !s.e9Xray; label = s.e9Xray ? '🔬 Скрыть X-Ray' : '🔬 Показать X-Ray слои'; }
        const rl = document.getElementById('practicum-run-label');
        if (rl && typeof label === 'string') rl.textContent = label;
        this.syncActionButtons();
      }

      // ===================== UPDATE =====================
      update(dt) {
        if (!dt) return;
        dt = Math.min(0.05, dt);
        this.time += dt;
        const s = this.sim;
        const id = this.activeExperiment;

        if (id === 1) {
          if (this._runActive) {
            s.e1Dist -= dt * 6;
            if (s.e1Dist <= 20) { s.e1Dist = 20; this._runActive = false; const rl=document.getElementById('practicum-run-label'); if(rl) rl.textContent='▶ Авто-приближение'; }
            this.syncControl('dist', s.e1Dist);
          }
        } else if (id === 3) {
          // pupil dynamics
          const target = s.e3LightOn ? 2.5 : 7.0;
          const speed = s.e3LightOn ? 5.5 : 2.2;
          s.e3PupilL += (target - s.e3PupilL) * (1 - Math.exp(-speed * dt));
          s.e3PupilR += (target - s.e3PupilR) * (1 - Math.exp(-speed * dt));
          s.e3Signal = Math.max(0, s.e3Signal - dt * 1.5);
          if (s.e3Flash > 0) { s.e3Signal = 1; s.e3Flash = Math.max(0, s.e3Flash - dt); }
        } else if (id === 4) {
          const boost = s.e4Boost ? 6 : 1;
          if (s.e4Running && s.e4Phase === 'fix') {
            s.e4Timer -= dt * boost;
            // depletion rates per channel
            const rate = 0.035 * dt * boost;
            if (s.e4Color === 'red') { s.e4Deplete.L = Math.min(1, s.e4Deplete.L + rate); s.e4Deplete.M = Math.min(1, s.e4Deplete.M + rate * 0.15); }
            else if (s.e4Color === 'green') { s.e4Deplete.M = Math.min(1, s.e4Deplete.M + rate); s.e4Deplete.L = Math.min(1, s.e4Deplete.L + rate * 0.15); }
            else { s.e4Deplete.S = Math.min(1, s.e4Deplete.S + rate); }
            if (s.e4Timer <= 0) { s.e4Timer = 0; s.e4Phase = 'white'; s.e4Running = false; s.e4Phantom = 1; const rl=document.getElementById('practicum-run-label'); if(rl) rl.textContent='▶ Повторить фиксацию'; }
          }
          if (s.e4Phase === 'white') {
            // resynthesis
            const rec = 0.025 * dt * boost;
            s.e4Deplete.L = Math.max(0, s.e4Deplete.L - rec);
            s.e4Deplete.M = Math.max(0, s.e4Deplete.M - rec);
            s.e4Deplete.S = Math.max(0, s.e4Deplete.S - rec);
            const total = s.e4Deplete.L + s.e4Deplete.M + s.e4Deplete.S;
            s.e4Phantom = Math.min(1, total / 1.2);
          }
        } else if (id === 5) {
          if (s.e5Hold) {
            s.e5HoldT += dt;
            const t = Math.min(1, s.e5HoldT / 15);
            s.e5Fade = Math.max(0, 1 - t);
            s.e5Spikes = Math.max(0.05, 1 - t * 0.95);
            s.e5Micro = 0;
          } else {
            s.e5Fade += (1 - s.e5Fade) * (1 - Math.exp(-6 * dt));
            s.e5Spikes += (1 - s.e5Spikes) * (1 - Math.exp(-6 * dt));
            s.e5Micro = Math.max(0, s.e5Micro - dt * 1.8);
            s.e5HoldT = Math.max(0, s.e5HoldT - dt * 4);
          }
        } else if (id === 7) {
          if (this._runActive) {
            s.e7Angle += (this._runDir || -1) * dt * 18;
            if (s.e7Angle <= 0) { s.e7Angle = 0; this._runDir = 1; }
            if (s.e7Angle >= 90) { s.e7Angle = 90; this._runDir = -1; }
            this.syncControl('angle7', s.e7Angle);
          }
        } else if (id === 8) {
          if (this._runActive) s.e8Speed = Math.min(25, s.e8Speed + dt * 0.5);
          s.e8Speed = Math.max(1, Math.min(25, s.e8Speed));
          s.e8Angle = (s.e8Angle + dt * s.e8Speed * Math.PI * 2) % (Math.PI * 2);
          this.syncControl('speed8', s.e8Speed);
        }
      }

      // ===================== RENDER =====================
      render(ctx, camera) {
        const cvsEl = ctx.canvas;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
        const W = cvsEl.clientWidth || 800, H = cvsEl.clientHeight || 600;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, cvsEl.width, cvsEl.height);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#05080f';
        ctx.fillRect(0, 0, W, H);
        ctx.save();

        const layout = document.getElementById('practicum-layout');
        const active = layout && layout.classList.contains('active');
        if (!active) { ctx.restore(); this.renderPip(); return; }

        // compute stage bounds from DOM panels
        const list = document.getElementById('practicum-list');
        const info = document.getElementById('practicum-info');
        const lr = list ? list.getBoundingClientRect() : null;
        const ir = info ? info.getBoundingClientRect() : null;
        const cvs = ctx.canvas.getBoundingClientRect();
        const isNarrow = W < 980;
        let sx = 12, sy = 76, sw = W - 24, sh = H - 88;
        if (lr && ir) {
          const lRight = lr.right - cvs.left;
          const iLeft = ir.left - cvs.left;
          const top = Math.max(lr.bottom, ir.top) - cvs.top;
          if (!isNarrow) {
            sx = lRight + 12; sw = iLeft - lRight - 24; sy = 76; sh = H - 88;
          } else {
            sx = 12; sw = W - 24; sy = 76;
            const bottom = Math.min(ir.top - cvs.top - 12, H - 12);
            sh = Math.max(220, bottom - sy);
          }
        }
        if (sw < 320) { sx = 12; sw = W - 24; }
        if (sh < 220) { sy = 76; sh = H - 88; }
        this._stage = { x: sx, y: sy, w: sw, h: sh };

        // stage bg
        ctx.save();
        this.rr(ctx, sx, sy, sw, sh, 14);
        ctx.fillStyle = 'rgba(8, 14, 28, 0.72)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.18)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();

        const id = this.activeExperiment;
        const drawFn = this['drawExp' + id];
        if (typeof drawFn === 'function') drawFn.call(this, ctx, this._stage);
        else this.drawExp1(ctx, this._stage);

        ctx.restore();
        this.renderPip();
      }

      rr(ctx, x, y, w, h, r) {
        r = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
      }

      _panel(ctx, x, y, w, h, title, color) {
        ctx.save();
        this.rr(ctx, x, y, w, h, 10);
        ctx.fillStyle = 'rgba(7, 12, 22, 0.55)';
        ctx.fill();
        ctx.strokeStyle = color || 'rgba(0, 240, 255, 0.18)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = color || '#8fd3e8';
        ctx.font = '700 11px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(title, x + 10, y + 18);
        ctx.restore();
      }

      _text(ctx, str, x, y, color, font, align) {
        ctx.fillStyle = color || '#cbd5e1';
        ctx.font = font || '11px Inter, sans-serif';
        ctx.textAlign = align || 'left';
        ctx.fillText(str, x, y);
      }

      lerp(a,b,t){ return a+(b-a)*t; }
      clamp(v,a,b){ return Math.max(a, Math.min(b,v)); }

      // ---------- shared anatomy ----------
      drawEyeSide(ctx, ex, ey, R, o) {
        o = o || {};
        const acc = o.acc || 0;
        ctx.save();
        // sclera
        const g = ctx.createRadialGradient(ex - R * 0.3, ey - R * 0.3, R * 0.1, ex, ey, R);
        g.addColorStop(0, 'rgba(220, 240, 255, 0.16)');
        g.addColorStop(1, 'rgba(90, 130, 170, 0.03)');
        ctx.beginPath(); ctx.arc(ex, ey, R, 0, Math.PI * 2);
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = 'rgba(140, 205, 235, 0.55)'; ctx.lineWidth = 1.6; ctx.stroke();

        // choroid / retina (posterior half)
        ctx.beginPath(); ctx.arc(ex, ey, R * 0.94, Math.PI * 0.5, Math.PI * 1.5);
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.45)'; ctx.lineWidth = 3.5; ctx.stroke();
        ctx.beginPath(); ctx.arc(ex, ey, R * 0.88, Math.PI * 0.5, Math.PI * 1.5);
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.65)'; ctx.lineWidth = 2.2; ctx.stroke();

        // fovea & disc markers
        const fx = ex - R * 0.88, fy = ey;
        const dx = ex - R * 0.68, dy = ey + R * 0.36;
        ctx.beginPath(); ctx.arc(fx, fy, 3.2, 0, Math.PI * 2); ctx.fillStyle = '#fbbf24'; ctx.fill();
        ctx.beginPath(); ctx.arc(dx, dy, 3.6, 0, Math.PI * 2); ctx.fillStyle = '#f87171'; ctx.fill();
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.5)'; ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.arc(dx, dy, 7, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);

        // optic nerve
        ctx.beginPath();
        ctx.moveTo(dx, dy);
        ctx.bezierCurveTo(ex - R * 0.9, ey + R * 0.55, ex - R * 1.25, ey + R * 0.6, ex - R * 1.55, ey + R * 0.72);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)'; ctx.lineWidth = Math.max(5, R * 0.09); ctx.stroke();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)'; ctx.lineWidth = 1.2; ctx.stroke();

        // cornea
        ctx.beginPath();
        ctx.ellipse(ex + R * 0.92, ey, R * 0.17, R * 0.55, 0, -Math.PI / 2, Math.PI / 2);
        const cg = ctx.createLinearGradient(ex + R * 0.8, ey, ex + R, ey);
        cg.addColorStop(0, 'rgba(186, 230, 255, 0.5)'); cg.addColorStop(1, 'rgba(120, 190, 235, 0.08)');
        ctx.fillStyle = cg; ctx.fill();
        ctx.strokeStyle = 'rgba(190, 232, 255, 0.8)'; ctx.lineWidth = 1.4; ctx.stroke();

        // lens
        const lensH = R * (0.4 + acc * 0.16), lensW = R * (0.1 + acc * 0.05);
        ctx.beginPath(); ctx.ellipse(ex + R * 0.48, ey, lensW, lensH, 0, 0, Math.PI * 2);
        const lg = ctx.createRadialGradient(ex + R * 0.45, ey, 1, ex + R * 0.48, ey, lensH);
        lg.addColorStop(0, 'rgba(255, 240, 200, 0.55)'); lg.addColorStop(1, 'rgba(245, 158, 11, 0.08)');
        ctx.fillStyle = lg; ctx.fill();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.7)'; ctx.lineWidth = 1.2; ctx.stroke();

        // iris leaves
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)'; ctx.lineWidth = Math.max(2, R * 0.05);
        ctx.beginPath(); ctx.moveTo(ex + R * 0.62, ey - R * 0.46); ctx.lineTo(ex + R * 0.66, ey - R * 0.2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(ex + R * 0.62, ey + R * 0.46); ctx.lineTo(ex + R * 0.66, ey + R * 0.2); ctx.stroke();

        if (o.showLabels !== false) {
          this._text(ctx, 'fovea', fx - 2, fy - 8, '#fbbf24', '600 9px Inter', 'right');
          this._text(ctx, 'диск', dx + 8, dy + 14, '#f87171', '600 9px Inter', 'left');
        }
        ctx.restore();
      }

      drawEyeTop(ctx, ex, ey, R, o) {
        o = o || {};
        const acc = o.acc || 0;
        ctx.save();
        ctx.beginPath(); ctx.arc(ex, ey, R, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(180, 220, 250, 0.05)'; ctx.fill();
        ctx.strokeStyle = 'rgba(140, 205, 235, 0.55)'; ctx.lineWidth = 1.4; ctx.stroke();
        // cornea front (right)
        ctx.beginPath(); ctx.ellipse(ex + R * 0.92, ey, R * 0.18, R * 0.55, 0, -Math.PI / 2, Math.PI / 2);
        ctx.fillStyle = 'rgba(186, 230, 255, 0.24)'; ctx.fill();
        ctx.strokeStyle = 'rgba(190, 232, 255, 0.65)'; ctx.stroke();
        // lens
        const lensH = R * (0.3 + (1 - acc) * 0.24);
        ctx.beginPath(); ctx.ellipse(ex + R * 0.42, ey, R * 0.1, lensH, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.22)'; ctx.fill();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
        // axis
        const ang = o.axis || 0;
        ctx.beginPath(); ctx.moveTo(ex, ey);
        ctx.lineTo(ex + Math.cos(ang) * R * 2.2, ey + Math.sin(ang) * R * 2.2);
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.5)'; ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]);
        if (o.label) this._text(ctx, o.label, ex, ey + R + 15, '#8fa6c4', '600 9.5px Inter', 'center');
        ctx.restore();
      }

      drawEyeFront(ctx, cx, cy, R, o) {
        o = o || {};
        const pupilMM = o.pupil !== undefined ? o.pupil : 4;
        ctx.save();
        const g = ctx.createRadialGradient(cx - R * 0.25, cy - R * 0.25, 2, cx, cy, R);
        g.addColorStop(0, '#e8f6ff'); g.addColorStop(0.75, '#cfe6f5'); g.addColorStop(1, '#8fb4cc');
        ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = 'rgba(120, 190, 225, 0.9)'; ctx.lineWidth = 1.4; ctx.stroke();
        // iris
        ctx.beginPath(); ctx.arc(cx, cy, R * 0.56, 0, Math.PI * 2);
        ctx.fillStyle = o.iris || '#1d7fa8'; ctx.fill();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)'; ctx.lineWidth = 2; ctx.stroke();
        for (let i = 0; i < 22; i++) {
          const a = i / 22 * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * R * 0.44, cy + Math.sin(a) * R * 0.44);
          ctx.lineTo(cx + Math.cos(a) * R * 0.54, cy + Math.sin(a) * R * 0.54);
          ctx.strokeStyle = 'rgba(160, 220, 255, 0.22)'; ctx.lineWidth = 1; ctx.stroke();
        }
        // pupil
        const pr = R * (0.1 + (pupilMM / 7) * 0.34);
        ctx.beginPath(); ctx.arc(cx, cy, pr, 0, Math.PI * 2);
        ctx.fillStyle = '#03070d'; ctx.fill();
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.45)'; ctx.lineWidth = 1.2; ctx.stroke();
        // highlight
        ctx.beginPath(); ctx.arc(cx - R * 0.22, cy - R * 0.24, R * 0.12, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fill();
        if (o.label) this._text(ctx, o.label, cx, cy + R + 16, '#cbd5e1', '600 10px Inter', 'center');
        if (o.mm !== false) this._text(ctx, pupilMM.toFixed(1) + ' мм', cx, cy + R + 30, '#00f0ff', '600 9.5px Fira Code', 'center');
        ctx.restore();
      }

      drawSpikes(ctx, x, y, w, h, level, color) {
        ctx.save();
        ctx.strokeStyle = 'rgba(148,163,184,0.18)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x + w, y + h); ctx.stroke();
        ctx.beginPath();
        const n = 26;
        for (let i = 0; i < n; i++) {
          const px = x + (i / (n - 1)) * w;
          const spike = (i % 3 === 0) ? 1 : 0;
          const amp = spike * level * h * (0.6 + 0.4 * Math.random());
          ctx.moveTo(px, y + h);
          ctx.lineTo(px, y + h - amp);
        }
        ctx.strokeStyle = color || '#34d399'; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.restore();
      }

      // ===================== EXPERIMENT 1 =====================
      drawExp1(ctx, st) {
        const s = this.sim;
        const pad = 14, head = 34;
        const bodyY = st.y + head;
        const eyeW = Math.min(300, st.w * 0.44);
        const sceneW = st.w - eyeW - pad * 3;
        const sx = st.x + pad;
        const panelX = st.x + st.w - eyeW - pad;
        const panelY = bodyY + 2;
        const panelH = st.h - head - 18;
        const ex = panelX + eyeW / 2, ey = panelY + panelH * 0.38;
        const R = Math.min(eyeW * 0.3, panelH * 0.26, 100);
        const dist = s.e1Dist;
        const blind = dist >= 25 && dist <= 30;
        const k = Math.max(0.55, Math.min(1.25, 50 / dist));

        this._text(ctx, 'Опыт 1 · Слепое пятно Мариотта', sx, st.y + 21, '#00f0ff', '700 12px Inter');
        this._text(ctx, 'дистанция ' + Math.round(dist) + ' см', panelX + eyeW, st.y + 21, blind ? '#fbbf24' : '#8fa6c4', '600 11px Fira Code', 'right');

        // card
        const boardW = Math.min(sceneW * 0.92, 250 * k);
        const boardH = boardW * 0.6;
        const boardX = sx + (sceneW - boardW) / 2;
        const boardY = bodyY + 58;
        ctx.save();
        this.rr(ctx, boardX, boardY, boardW, boardH, 5);
        ctx.fillStyle = '#f3f1e8'; ctx.fill();
        ctx.strokeStyle = 'rgba(20,30,45,0.18)'; ctx.lineWidth = 1; ctx.stroke();
        const crossX = boardX + boardW * 0.26, crossY = boardY + boardH * 0.55;
        const cs = Math.max(6, 9 * k);
        ctx.strokeStyle = '#111827'; ctx.lineWidth = Math.max(2, 2.2 * k);
        ctx.beginPath(); ctx.moveTo(crossX - cs, crossY); ctx.lineTo(crossX + cs, crossY); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(crossX, crossY - cs); ctx.lineTo(crossX, crossY + cs); ctx.stroke();
        this._text(ctx, 'фиксируйте', crossX, crossY + cs + 14, 'rgba(17,24,39,0.65)', '600 8px Inter', 'center');
        const circX = boardX + boardW * 0.74, circY = boardY + boardH * 0.55;
        const cr = Math.max(7, 11 * k);
        if (!blind) {
          ctx.beginPath(); ctx.arc(circX, circY, cr, 0, Math.PI * 2);
          ctx.fillStyle = '#111827'; ctx.fill();
        } else {
          ctx.beginPath(); ctx.arc(circX, circY, cr + 12, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(251,191,36,0.85)'; ctx.lineWidth = 2; ctx.setLineDash([3,3]); ctx.stroke(); ctx.setLineDash([]);
          this._text(ctx, 'кружок пропал', circX, circY - cr - 17, '#fbbf24', '700 9.5px Inter', 'center');
        }
        ctx.restore();
        this._text(ctx, 'лист 20 × 10 см', boardX + boardW / 2, boardY - 12, 'rgba(148,163,184,0.8)', '600 9px Inter', 'center');

        // distance scale
        const scY = boardY + boardH + 62;
        ctx.beginPath(); ctx.moveTo(sx + 10, scY); ctx.lineTo(sx + sceneW - 10, scY);
        ctx.strokeStyle = 'rgba(148,163,184,0.35)'; ctx.lineWidth = 1; ctx.stroke();
        for (let d = 20; d <= 50; d += 5) {
          const t = (d - 20) / 30;
          const x = sx + sceneW - 10 - t * (sceneW - 20);
          ctx.beginPath(); ctx.moveTo(x, scY - 4); ctx.lineTo(x, scY + 4); ctx.stroke();
          if (d % 10 === 0) this._text(ctx, d + '', x, scY + 15, 'rgba(148,163,184,0.75)', '500 9px Fira Code', 'center');
        }
        const bx1 = sx + sceneW - 10 - ((30 - 20) / 30) * (sceneW - 20);
        const bx2 = sx + sceneW - 10 - ((25 - 20) / 30) * (sceneW - 20);
        ctx.fillStyle = 'rgba(251,191,36,0.2)';
        ctx.fillRect(bx1, scY - 8, bx2 - bx1, 16);
        this._text(ctx, 'слепое пятно 25–30 см', (bx1 + bx2) / 2, scY - 14, '#fbbf24', '600 9px Inter', 'center');
        this._text(ctx, '50 см', sx + 12, scY + 32, 'rgba(148,163,184,0.6)', '500 8px Inter', 'left');
        this._text(ctx, '20 см', sx + sceneW - 12, scY + 32, 'rgba(148,163,184,0.6)', '500 8px Inter', 'right');

        // mechanism strip
        const stripY = scY + 52;
        const cards = [
          { t: '50 см', d: 'кружок на рецепторах', c: '#34d399' },
          { t: '25–30 см', d: 'луч → диск нерва', c: '#fbbf24' },
          { t: 'V1', d: 'заполнение белым', c: '#00f0ff' }
        ];
        const cw = (sceneW - 16) / 3;
        cards.forEach((c, i) => {
          const x = sx + i * (cw + 8);
          this.rr(ctx, x, stripY, cw, 64, 8);
          ctx.fillStyle = blind && i === 1 ? 'rgba(251,191,36,0.14)' : 'rgba(255,255,255,0.04)'; ctx.fill();
          ctx.strokeStyle = blind && i === 1 ? 'rgba(251,191,36,0.6)' : 'rgba(148,163,184,0.18)'; ctx.lineWidth = 1; ctx.stroke();
          this._text(ctx, c.t, x + 9, stripY + 20, c.c, '700 11px Fira Code');
          this._text(ctx, c.d, x + 9, stripY + 38, 'rgba(203,213,225,0.82)', '500 8.5px Inter');
          this._text(ctx, i < 2 ? '⟶' : '✓', x + cw - 14, stripY + 54, c.c, '700 10px Inter', 'center');
        });

        // observation card
        const obsY = stripY + 82, obsH = 118;
        const obsC = blind ? '#fbbf24' : dist < 25 ? '#00f0ff' : '#34d399';
        const obsTitle = blind ? 'Кружок исчез' : dist < 25 ? 'Кружок снова виден' : 'Кружок виден';
        const obsLine = blind ? 'изображение попало на диск зрительного нерва' : dist < 25 ? 'изображение сместилось с диска' : 'изображение на сетчатке вне диска';
        this.rr(ctx, sx, obsY, sceneW, obsH, 10);
        ctx.fillStyle = blind ? 'rgba(251,191,36,0.07)' : 'rgba(255,255,255,0.03)'; ctx.fill();
        ctx.strokeStyle = blind ? 'rgba(251,191,36,0.4)' : 'rgba(148,163,184,0.16)'; ctx.lineWidth = 1; ctx.stroke();
        const oix = sx + 34, oiy = obsY + 44;
        ctx.beginPath(); ctx.arc(oix, oiy, 18, 0, Math.PI * 2);
        if (blind) {
          ctx.strokeStyle = obsC; ctx.lineWidth = 1.6; ctx.setLineDash([3,3]); ctx.stroke(); ctx.setLineDash([]);
          this._text(ctx, '?', oix, oiy + 5, obsC, '700 14px Inter', 'center');
        } else {
          ctx.fillStyle = '#0f172a'; ctx.fill();
          ctx.strokeStyle = obsC; ctx.lineWidth = 1.6; ctx.stroke();
        }
        this._text(ctx, obsTitle, sx + 64, obsY + 30, obsC, '700 13px Inter');
        this._text(ctx, obsLine, sx + 64, obsY + 48, 'rgba(203,213,225,0.82)', '500 8.5px Inter');
        this._text(ctx, blind ? 'мозг заполняет пустое место фоном' : 'сигнал от кружка доходит до V1', sx + 64, obsY + 66, 'rgba(148,163,184,0.7)', '500 8.5px Inter');
        this._text(ctx, 'дистанция ' + Math.round(dist) + ' см', sx + 64, obsY + 94, obsC, '600 9px Fira Code');

        // eye panel
        this._panel(ctx, panelX, panelY, eyeW, panelH, 'Правый глаз · ход лучей');
        this.drawEyeSide(ctx, ex, ey, R, { acc: 0.15 });
        const fovX = ex - R * 0.88, fovY = ey;
        const discX = ex - R * 0.68, discY = ey + R * 0.36;
        const corneaX = ex + R * 0.92, lensX = ex + R * 0.48;
        const ray = (srcX, srcY, tx, ty, color, dash) => {
          ctx.beginPath();
          ctx.moveTo(srcX, srcY);
          ctx.lineTo(corneaX, ey + (srcY - ey) * 0.22);
          ctx.lineTo(lensX, ey + (ty - ey) * 0.5);
          ctx.lineTo(tx, ty);
          ctx.strokeStyle = color; ctx.lineWidth = 1.5;
          if (dash) ctx.setLineDash([5,4]);
          ctx.stroke(); ctx.setLineDash([]);
          ctx.beginPath(); ctx.arc(tx, ty, 3, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
        };
        ray(crossX, crossY, fovX, fovY, '#34d399', false);
        ray(circX, circY, blind ? discX : fovX, blind ? discY : fovY + 7, '#f472b6', blind);
        // lens crossing labels
        this._text(ctx, 'фовеа', fovX - 4, fovY - 10, '#fbbf24', '600 8.5px Inter', 'right');
        this._text(ctx, 'диск', discX + 6, discY + 14, '#f87171', '600 8.5px Inter');
        this._text(ctx, blind ? 'луч на диск: 0 рецепторов' : 'луч на фовеа', ex, ey + R + 30, blind ? '#f87171' : '#34d399', '600 9px Inter', 'center');

        // nerve trace
        const traceX = panelX + 12, traceY = Math.min(panelY + panelH - 92, ey + R + 48);
        this._text(ctx, 'n. opticus · частота спайков', traceX, traceY - 6, 'rgba(148,163,184,0.85)', '600 8.5px Inter');
        this.drawSpikes(ctx, traceX, traceY, eyeW - 24, 30, blind ? 0.04 : 0.85, blind ? '#64748b' : '#34d399');
        if (blind) {
          this.rr(ctx, traceX, traceY + 38, eyeW - 24, 24, 6);
          ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fill();
          this._text(ctx, 'V1: заполнение белым полем', traceX + 7, traceY + 54, '#0b1220', '700 8.5px Inter');
        }
        this._text(ctx, blind ? 'сигнал от кружка = 0' : 'сигнал от кружка есть', traceX, traceY + (blind ? 80 : 44), blind ? '#fbbf24' : '#34d399', '600 9px Inter');
      }

      // ===================== EXPERIMENT 2 =====================
      drawExp2(ctx, st) {
        const s = this.sim;
        const focus = s.e2Focus; // 0 near, 1 far
        const pad = 14, head = 34;
        const y0 = st.y + head + 20;
        const left = st.x + pad;
        const right = st.x + st.w - pad;
        const totalW = right - left;
        const xEye = left + 66;
        const y1 = y0 + 64, y2 = y0 + 204;
        const yMid = (y1 + y2) / 2;
        const R = 34;
        const acc = 1 - focus;
        const ang = (1 - focus) * 0.1;

        this._text(ctx, 'Опыт 2 · «Дыра в ладони» — бинокулярная фузия', left, st.y + 21, '#00f0ff', '700 12px Inter');
        this._text(ctx, focus > 0.75 ? 'фокус вдаль · оси параллельны' : 'фокус ближе · оси сходятся', right, st.y + 21, focus > 0.75 ? '#34d399' : '#fbbf24', '600 10px Inter', 'right');

        // channel labels
        this._text(ctx, 'ЛЕВЫЙ КАНАЛ · экран-решётка', left, y1 - 48, '#38bdf8', '700 9.5px Inter');
        this._text(ctx, 'ПРАВЫЙ КАНАЛ · оптическая трубка', left, y2 - 48, '#a78bfa', '700 9.5px Inter');

        // eyes
        this.drawEyeTop(ctx, xEye, y1, R, { acc: acc, axis: ang, label: 'глаз 1' });
        this.drawEyeTop(ctx, xEye, y2, R, { acc: acc, axis: -ang, label: 'глаз 2' });

        // screen (left channel)
        const scrX = left + totalW * 0.55;
        ctx.save();
        ctx.fillStyle = 'rgba(56,189,248,0.06)';
        this.rr(ctx, scrX, y1 - 48, 18, 96, 3); ctx.fill();
        ctx.strokeStyle = 'rgba(56,189,248,0.55)'; ctx.lineWidth = 1.2;
        for (let i = 0; i <= 6; i++) {
          const yy = y1 - 46 + i * 16;
          ctx.beginPath(); ctx.moveTo(scrX, yy); ctx.lineTo(scrX + 18, yy); ctx.stroke();
        }
        ctx.beginPath(); ctx.moveTo(scrX + 18, y1 - 48); ctx.lineTo(scrX + 18, y1 + 48); ctx.stroke();
        ctx.restore();
        this._text(ctx, 'решётка 5 мм', scrX + 24, y1 - 22, 'rgba(148,163,184,0.8)', '500 8.5px Inter');

        // tube (right channel)
        const tubeX = xEye + R * 1.1;
        ctx.beginPath(); ctx.moveTo(tubeX, y2 - 22); ctx.lineTo(right - 6, y2 - 22);
        ctx.moveTo(tubeX, y2 + 22); ctx.lineTo(right - 6, y2 + 22);
        ctx.strokeStyle = 'rgba(167,139,250,0.5)'; ctx.lineWidth = 2; ctx.stroke();
        const fg = ctx.createLinearGradient(right - 120, 0, right, 0);
        fg.addColorStop(0, 'rgba(167,139,250,0)'); fg.addColorStop(1, 'rgba(167,139,250,0.2)');
        ctx.fillStyle = fg; ctx.fillRect(right - 120, y2 - 22, 114, 44);
        this._text(ctx, 'дальний фон', right - 8, y2 + 38, 'rgba(167,139,250,0.85)', '500 8.5px Inter', 'right');

        // optical axes
        const ty1 = yMid + (y1 - yMid) * focus;
        const ty2 = yMid + (y2 - yMid) * focus;
        const ax = right - 10;
        ctx.beginPath(); ctx.moveTo(xEye, y1);
        ctx.lineTo(ax, ty1);
        ctx.moveTo(xEye, y2); ctx.lineTo(ax, ty2);
        ctx.strokeStyle = 'rgba(0,240,255,0.65)'; ctx.lineWidth = 1.4; ctx.setLineDash([5,5]); ctx.stroke(); ctx.setLineDash([]);
        this._text(ctx, 'оптические оси', ax - 64, ty1 - 12, 'rgba(0,240,255,0.8)', '600 8.5px Inter');

        // fusion window
        const fw = 74, fh = 46 + 74 * focus;
        const fx = left + totalW * 0.78 - fw / 2, fy = yMid - fh / 2;
        ctx.save();
        this.rr(ctx, fx, fy, fw, fh, 10);
        ctx.fillStyle = 'rgba(52,211,153,' + (0.06 + 0.16 * focus) + ')';
        ctx.fill();
        ctx.strokeStyle = 'rgba(52,211,153,' + (0.3 + 0.5 * focus) + ')';
        ctx.lineWidth = 1.4; ctx.stroke();
        ctx.restore();
        this._text(ctx, 'окно фузии', fx + fw / 2, fy + fh / 2 + 4, '#a7f3d0', '700 9px Inter', 'center');
        this._text(ctx, focus > 0.75 ? 'каналы сливаются' : 'каналы разведены', fx + fw / 2, fy - 8, '#a7f3d0', '600 8.5px Inter', 'center');

        // bottom cards: accommodation + fusion
        const cardY = y0 + 334, cardH = 160;
        const cardW = (totalW - 12) / 2;
        // accommodation
        this.rr(ctx, left, cardY, cardW, cardH, 9);
        ctx.fillStyle = 'rgba(255,255,255,0.035)'; ctx.fill();
        ctx.strokeStyle = 'rgba(148,163,184,0.18)'; ctx.stroke();
        this._text(ctx, 'Аккомодация', left + 12, cardY + 19, '#a78bfa', '700 9px Inter');
        const lensCX = left + 82, lensCY = cardY + 92;
        const lensH = 34 + 26 * acc;
        ctx.beginPath(); ctx.ellipse(lensCX, lensCY, 15, lensH / 2, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(251,191,36,0.22)'; ctx.fill();
        ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 1.6; ctx.stroke();
        ctx.fillStyle = 'rgba(167,139,250,0.5)';
        this.rr(ctx, lensCX - 44, lensCY - 18, 12, 36, 3); ctx.fill();
        this.rr(ctx, lensCX + 32, lensCY - 18, 12, 36, 3); ctx.fill();
        for (let i = -2; i <= 2; i++) {
          ctx.beginPath(); ctx.moveTo(lensCX - 32, lensCY + i * 7); ctx.lineTo(lensCX - 16, lensCY + i * 4);
          ctx.moveTo(lensCX + 32, lensCY + i * 7); ctx.lineTo(lensCX + 16, lensCY + i * 4);
          ctx.strokeStyle = 'rgba(203,213,225,0.5)'; ctx.lineWidth = 1; ctx.stroke();
        }
        this._text(ctx, 'цилиарная мышца', lensCX - 34, lensCY + 40, 'rgba(167,139,250,0.85)', '500 7px Inter', 'center');
        this._text(ctx, 'связки', lensCX, lensCY + 40, 'rgba(203,213,225,0.7)', '500 7px Inter', 'center');
        this._text(ctx, focus > 0.75 ? 'плоский · мышца расслаблена' : 'выпуклый · мышца сокращена', left + 132, cardY + 80, '#fbbf24', '600 8.5px Inter');
        this._text(ctx, focus > 0.75 ? 'фокус вдаль' : 'фокус ближе', left + 132, cardY + 98, 'rgba(203,213,225,0.8)', '500 8px Inter');

        // fusion diagram
        const fx0 = left + cardW + 12, fcx = fx0 + cardW / 2, fcy = cardY + 86;
        this.rr(ctx, fx0, cardY, cardW, cardH, 9);
        ctx.fillStyle = 'rgba(255,255,255,0.035)'; ctx.fill();
        ctx.strokeStyle = 'rgba(148,163,184,0.18)'; ctx.stroke();
        this._text(ctx, 'Бинокулярная фузия', fx0 + 12, cardY + 19, '#34d399', '700 9px Inter');
        ctx.beginPath(); ctx.arc(fcx - 24, fcy, 34, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(56,189,248,0.12)'; ctx.fill(); ctx.strokeStyle = 'rgba(56,189,248,0.7)'; ctx.stroke();
        ctx.beginPath(); ctx.arc(fcx + 24, fcy, 34, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(167,139,250,0.12)'; ctx.fill(); ctx.strokeStyle = 'rgba(167,139,250,0.7)'; ctx.stroke();
        ctx.beginPath(); ctx.ellipse(fcx, fcy, 10, 26, 0, 0, Math.PI * 2);
        ctx.fillStyle = focus > 0.75 ? 'rgba(52,211,153,0.28)' : 'rgba(148,163,184,0.12)'; ctx.fill();
        ctx.strokeStyle = focus > 0.75 ? '#34d399' : 'rgba(148,163,184,0.4)'; ctx.lineWidth = 1.2; ctx.stroke();
        this._text(ctx, 'окно', fcx, fcy + 3, focus > 0.75 ? '#a7f3d0' : 'rgba(148,163,184,0.7)', '600 6.5px Inter', 'center');
        this._text(ctx, 'L', fcx - 24, fcy + 46, '#38bdf8', '700 8px Fira Code', 'center');
        this._text(ctx, 'R', fcx + 24, fcy + 46, '#a78bfa', '700 8px Fira Code', 'center');
        this._text(ctx, focus > 0.75 ? 'окно открыто' : 'окна нет', fcx, cardY + 138, focus > 0.75 ? '#34d399' : '#fbbf24', '700 9px Inter', 'center');

        // explanatory strip
        this._text(ctx, 'Дальний фокус → цилиарная мышца расслаблена → связки натянуты → хрусталик плоский.', left, st.y + st.h - 18, 'rgba(148,163,184,0.85)', '500 9.5px Inter');
      }

      // ===================== EXPERIMENT 3 =====================
      drawExp3(ctx, st) {
        const s = this.sim;
        const pad = 14, head = 34;
        const left = st.x + pad, right = st.x + st.w - pad;
        const top = st.y + head + 8;
        const mid = (left + right) / 2;
        const eyeY = st.y + st.h - 150;
        const eyeR = 52;
        const eL = mid - 92, eR = mid + 92;

        this._text(ctx, 'Опыт 3 · Рефлекс Пуркине · прямой и содружественный миоз', left, st.y + 21, '#00f0ff', '700 12px Inter');
        this._text(ctx, 'ipRGC → претектум → оба ядра Эдингера–Вестфаля → CN III', left, st.y + 38, 'rgba(167,139,250,0.9)', '600 9px Inter');

        // arc nodes
        const ewL = mid - 52, ewR = mid + 52;
        const nodes = [
          { x: left + 34, y: top + 66, label: 'сетчатка', sub: 'ipRGC', color: '#34d399' },
          { x: left + st.w * 0.3, y: top + 34, label: 'претектум', sub: '', color: '#a78bfa' },
          { x: ewL, y: top + 12, label: 'EW L', sub: 'ядро', color: '#fbbf24' },
          { x: ewR, y: top + 12, label: 'EW R', sub: 'ядро', color: '#fbbf24' }
        ];
        // path
        ctx.beginPath();
        ctx.moveTo(nodes[0].x, nodes[0].y);
        ctx.lineTo(nodes[1].x, nodes[1].y);
        ctx.lineTo(nodes[2].x, nodes[2].y);
        ctx.moveTo(nodes[1].x, nodes[1].y);
        ctx.lineTo(nodes[3].x, nodes[3].y);
        ctx.moveTo(nodes[2].x, nodes[2].y);
        ctx.quadraticCurveTo(ewL - 8, top + 90, eL, eyeY - eyeR - 14);
        ctx.moveTo(nodes[3].x, nodes[3].y);
        ctx.quadraticCurveTo(ewR + 8, top + 90, eR, eyeY - eyeR - 14);
        ctx.strokeStyle = 'rgba(167,139,250,0.22)'; ctx.lineWidth = 8; ctx.lineCap = 'round'; ctx.stroke();
        ctx.strokeStyle = 'rgba(167,139,250,0.55)'; ctx.lineWidth = 2; ctx.stroke();

        nodes.forEach(n => {
          ctx.beginPath(); ctx.arc(n.x, n.y, 10, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(8,14,26,0.95)'; ctx.fill();
          ctx.strokeStyle = n.color; ctx.lineWidth = 1.8; ctx.stroke();
          this._text(ctx, n.label, n.x, n.y + 24, n.color, '700 8.5px Inter', 'center');
          if (n.sub) this._text(ctx, n.sub, n.x, n.y + 35, 'rgba(203,213,225,0.65)', '500 7.5px Inter', 'center');
        });

        // signal pulses
        if (s.e3LightOn) {
          const t = (this.time * 0.7) % 1;
          const segs = [
            [nodes[0], nodes[1]], [nodes[1], nodes[2]], [nodes[2], { x: eL, y: eyeY - eyeR }],
            [nodes[1], nodes[3]], [nodes[3], { x: eR, y: eyeY - eyeR }]
          ];
          segs.forEach((sg, i) => {
            const tt = (t + i * 0.09) % 1;
            const px = sg[0].x + (sg[1].x - sg[0].x) * tt;
            const py = sg[0].y + (sg[1].y - sg[0].y) * tt;
            ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2);
            ctx.fillStyle = '#00f0ff'; ctx.fill();
          });
        }

        this._text(ctx, 'CN III', eL - 8, eyeY - eyeR - 40, 'rgba(244,114,182,0.85)', '600 8px Inter', 'right');
        this._text(ctx, 'CN III', eR + 8, eyeY - eyeR - 40, 'rgba(244,114,182,0.85)', '600 8px Inter');
        const statusTxt = s.e3LightOn ? 'свет включён · миоз 7.0 → 2.5 мм' : 'свет выключен · зрачки 7.0 мм';
        const chipW = 204, chipX = st.x + st.w - 14 - chipW, chipY = top + 142;
        this.rr(ctx, chipX, chipY, chipW, 22, 11);
        ctx.fillStyle = 'rgba(8,14,26,0.92)'; ctx.fill();
        ctx.strokeStyle = s.e3LightOn ? 'rgba(251,191,36,0.5)' : 'rgba(148,163,184,0.25)'; ctx.lineWidth = 1; ctx.stroke();
        this._text(ctx, statusTxt, chipX + chipW / 2, chipY + 14, s.e3LightOn ? '#fbbf24' : '#8fa6c4', '600 8.5px Inter', 'center');

        // septum
        ctx.beginPath(); ctx.moveTo(mid, eyeY - eyeR - 26); ctx.lineTo(mid, eyeY + eyeR + 16);
        ctx.strokeStyle = 'rgba(148,163,184,0.35)'; ctx.lineWidth = 2; ctx.setLineDash([5,5]); ctx.stroke(); ctx.setLineDash([]);
        this._text(ctx, 'перегородка', mid, eyeY - eyeR - 34, 'rgba(148,163,184,0.6)', '500 8px Inter', 'center');

        // eyes
        this.drawEyeFront(ctx, eL, eyeY, eyeR, { pupil: s.e3PupilL, label: '', mm: false, iris: '#176f96' });
        this.drawEyeFront(ctx, eR, eyeY, eyeR, { pupil: s.e3PupilR, label: '', mm: false, iris: '#176f96' });
        this._text(ctx, 'освещённый · прямой', eL, eyeY + eyeR + 18, '#fbbf24', '600 9px Inter', 'center');
        this._text(ctx, 'другой · содружественный', eR, eyeY + eyeR + 18, '#34d399', '600 9px Inter', 'center');
        this._text(ctx, s.e3PupilL.toFixed(1) + ' мм', eL, eyeY + eyeR + 34, '#00f0ff', '700 10px Fira Code', 'center');
        this._text(ctx, s.e3PupilR.toFixed(1) + ' мм', eR, eyeY + eyeR + 34, '#00f0ff', '700 10px Fira Code', 'center');

        // flashlight
        const fx = st.x + this.clamp(s.e3LightX, 0.05, 0.95) * st.w;
        const fy = st.y + this.clamp(s.e3LightY, 0.08, 0.8) * st.h;
        const targetX = fx < mid ? eL : eR;
        const dx = targetX - fx, dy = eyeY - 10 - fy;
        const len = Math.hypot(dx, dy) || 1;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(fx + dx / len * 22, fy + dy / len * 22);
        ctx.lineTo(targetX - 34, eyeY - 46);
        ctx.lineTo(targetX + 34, eyeY - 10);
        ctx.closePath();
        ctx.fillStyle = s.e3LightOn ? 'rgba(251,191,36,0.16)' : 'rgba(251,191,36,0.05)'; ctx.fill();
        ctx.strokeStyle = 'rgba(251,191,36,0.35)'; ctx.lineWidth = 1; ctx.stroke();
        ctx.restore();
        this.rr(ctx, fx - 22, fy - 11, 44, 22, 6);
        ctx.fillStyle = '#1e293b'; ctx.fill();
        ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.beginPath(); ctx.arc(fx + 22, fy, 8, -Math.PI / 2, Math.PI / 2);
        ctx.fillStyle = s.e3LightOn ? '#fff7d6' : '#475569'; ctx.fill();
        this._text(ctx, 'перетащите фонарик', fx, fy - 19, 'rgba(251,191,36,0.85)', '600 8.5px Inter', 'center');
      }

      // ===================== EXPERIMENT 4 =====================
      drawExp4(ctx, st) {
        const s = this.sim;
        const pad = 14, head = 34;
        const left = st.x + pad, top = st.y + head;
        const leftW = st.w * 0.54;
        const fieldX = left, fieldY = top + 12;
        const fieldW = leftW - 18, fieldH = st.h - head - 44;
        const colorMap = {
          red: { main: '#ef4444', comp: '#22d3ee', name: 'красный', layer: 'L' },
          green: { main: '#22c55e', comp: '#d946ef', name: 'зелёный', layer: 'M' },
          blue: { main: '#3b82f6', comp: '#f59e0b', name: 'синий', layer: 'S' }
        };
        const cm = colorMap[s.e4Color] || colorMap.red;

        this._text(ctx, 'Опыт 4 · Последовательный цветовой образ', left, st.y + 21, '#00f0ff', '700 12px Inter');
        this._text(ctx, s.e4Phase === 'fix' ? 'фиксация: ' + Math.ceil(s.e4Timer) + ' с' : 'белое поле · фантом тает', st.x + st.w - pad, st.y + 21, s.e4Phase === 'fix' ? cm.main : '#fbbf24', '700 11px Fira Code', 'right');

        // field
        ctx.save();
        this.rr(ctx, fieldX, fieldY, fieldW, fieldH, 12);
        ctx.fillStyle = s.e4Phase === 'fix' ? '#070b12' : '#f4f1e8';
        ctx.fill();
        ctx.strokeStyle = 'rgba(148,163,184,0.25)'; ctx.lineWidth = 1; ctx.stroke();

        const cx = fieldX + fieldW / 2, cy = fieldY + fieldH / 2;
        const radius = Math.min(fieldW, fieldH) * 0.26;
        if (s.e4Phase === 'fix') {
          // colored disc
          ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.fillStyle = cm.main; ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.stroke();
          this._text(ctx, 'Стимул: ' + cm.name, cx, cy - radius - 54, cm.main, '700 12px Inter', 'center');
          this._text(ctx, 'смотрите на крестик', cx, cy - radius - 36, 'rgba(226,232,240,0.9)', '500 9px Inter', 'center');
          // fixation cross
          ctx.strokeStyle = '#111827'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(cx - 9, cy); ctx.lineTo(cx + 9, cy); ctx.moveTo(cx, cy - 9); ctx.lineTo(cx, cy + 9); ctx.stroke();
          // timer ring
          const frac = s.e4Timer / 30;
          ctx.beginPath(); ctx.arc(cx, cy, radius + 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
          ctx.strokeStyle = cm.main; ctx.lineWidth = 4; ctx.stroke();
          this._text(ctx, Math.ceil(s.e4Timer) + ' с', cx, cy + radius + 42, '#cbd5e1', '700 15px Fira Code', 'center');
          this._text(ctx, 'фиксируйте крестик · не мигайте', cx, cy + radius + 60, 'rgba(148,163,184,0.8)', '500 9px Inter', 'center');
        } else {
          // white field with complementary phantom
          const alpha = 0.85 * s.e4Phantom;
          ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.fillStyle = cm.comp + Math.round(alpha * 255).toString(16).padStart(2, '0');
          ctx.fill();
          ctx.strokeStyle = 'rgba(0,0,0,0.1)'; ctx.stroke();
          ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fillStyle = '#111827'; ctx.fill();
          this._text(ctx, 'комплементарный фантом', cx, fieldY + fieldH - 20, 'rgba(30,41,59,0.75)', '600 10px Inter', 'center');
          this._text(ctx, Math.round(s.e4Phantom * 100) + '%', cx, cy + radius + 36, '#0f172a', '700 13px Fira Code', 'center');
        }
        ctx.restore();

        // retina panel
        const rx = left + leftW + 4, ry = top + 12, rw = st.x + st.w - pad - rx, rh = st.h - head - 30;
        this._panel(ctx, rx, ry, rw, rh, 'Сетчатка · фотопигмент', 'rgba(248,113,113,0.35)');

        // retina cross-section strip
        const stripX = rx + 12, stripY = ry + 40, stripW = rw - 24;
        this.rr(ctx, stripX, stripY, stripW, 70, 7);
        ctx.fillStyle = 'rgba(15,23,42,0.75)'; ctx.fill();
        ctx.strokeStyle = 'rgba(148,163,184,0.15)'; ctx.lineWidth = 1; ctx.stroke();
        // RPE
        ctx.fillStyle = '#7c2d12';
        ctx.fillRect(stripX + 4, stripY + 54, stripW - 8, 9);
        this._text(ctx, 'RPE', stripX + stripW - 8, stripY + 50, 'rgba(251,191,36,0.8)', '600 7px Inter', 'right');
        // cones with pigment amount
        const coneCols = ['#ef4444', '#22c55e', '#3b82f6'];
        const coneKeys = ['L', 'M', 'S'];
        for (let i = 0; i < 12; i++) {
          const px = stripX + 12 + i * ((stripW - 24) / 11);
          const dep = s.e4Deplete[coneKeys[i % 3]] || 0;
          ctx.fillStyle = coneCols[i % 3];
          ctx.globalAlpha = 0.25 + 0.75 * (1 - dep);
          this.rr(ctx, px - 3, stripY + 22, 6, 30, 3); ctx.fill();
          ctx.globalAlpha = 1;
          ctx.beginPath(); ctx.arc(px, stripY + 18, 2.5, 0, Math.PI * 2); ctx.fillStyle = '#e2e8f0'; ctx.fill();
        }
        this._text(ctx, 'свет ↓', stripX + stripW - 8, stripY + 12, 'rgba(0,240,255,0.7)', '600 7.5px Inter', 'right');

        // cone bars
        const labels = [
          { key: 'L', name: 'L', color: '#ef4444', deplete: s.e4Deplete.L, wave: '560 нм' },
          { key: 'M', name: 'M', color: '#22c55e', deplete: s.e4Deplete.M, wave: '530 нм' },
          { key: 'S', name: 'S', color: '#3b82f6', deplete: s.e4Deplete.S, wave: '420 нм' }
        ];
        const barTop = ry + 158, barH = 112;
        const bw = Math.min(44, (rw - 48) / 3);
        this._text(ctx, 'Запас фотопигмента', rx + 12, barTop - 8, 'rgba(203,213,225,0.8)', '600 8.5px Inter');
        labels.forEach((L, i) => {
          const bx = rx + 16 + i * ((rw - 32) / 3);
          ctx.fillStyle = 'rgba(255,255,255,0.06)';
          this.rr(ctx, bx, barTop, bw, barH, 6); ctx.fill();
          const fillH = barH * (1 - L.deplete * 0.94);
          const grd = ctx.createLinearGradient(0, barTop + barH, 0, barTop);
          grd.addColorStop(0, L.color); grd.addColorStop(1, L.color + 'aa');
          ctx.fillStyle = grd;
          this.rr(ctx, bx, barTop + barH - fillH, bw, fillH, 6); ctx.fill();
          this._text(ctx, L.name, bx + bw / 2, barTop - 22, L.color, '700 11px Fira Code', 'center');
          this._text(ctx, Math.round((1 - L.deplete) * 100) + '%', bx + bw / 2, barTop + barH + 14, 'rgba(203,213,225,0.85)', '600 8.5px Fira Code', 'center');
          this._text(ctx, L.wave, bx + bw / 2, barTop + barH + 26, 'rgba(148,163,184,0.6)', '500 7px Inter', 'center');
          if (L.key === cm.layer) {
            this.rr(ctx, bx - 3, barTop - 3, bw + 6, barH + 6, 8);
            ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 1.5; ctx.stroke();
          }
        });

        // RPE resynthesis
        const rpeY = barTop + barH + 48;
        const rec = s.e4Phase === 'white' ? (1 - s.e4Phantom) : 0;
        this._text(ctx, 'RPE · ресинтез 11-цис-ретиналя', rx + 12, rpeY, 'rgba(251,191,36,0.85)', '600 8.5px Inter');
        ctx.fillStyle = 'rgba(251,191,36,0.14)';
        this.rr(ctx, rx + 12, rpeY + 8, rw - 24, 7, 4); ctx.fill();
        ctx.fillStyle = '#fbbf24';
        this.rr(ctx, rx + 12, rpeY + 8, (rw - 24) * rec, 7, 4); ctx.fill();
        this._text(ctx, Math.round(rec * 100) + '%', rx + rw - 12, rpeY + 22, '#fbbf24', '600 8px Fira Code', 'right');

        // complementary legend
        const legY = rpeY + 42;
        this._text(ctx, 'Комплементарная пара', rx + 12, legY, 'rgba(148,163,184,0.8)', '500 8.5px Inter');
        ctx.beginPath(); ctx.arc(rx + 22, legY + 24, 9, 0, Math.PI * 2); ctx.fillStyle = cm.main; ctx.fill();
        this._text(ctx, '→', rx + 38, legY + 28, 'rgba(203,213,225,0.7)', '700 12px Inter', 'center');
        ctx.beginPath(); ctx.arc(rx + 56, legY + 24, 9, 0, Math.PI * 2); ctx.fillStyle = cm.comp; ctx.fill();
        this._text(ctx, cm.name + ' → ' + (s.e4Color === 'red' ? 'циан' : s.e4Color === 'green' ? 'пурпур' : 'жёлтый'), rx + 72, legY + 28, cm.comp, '700 9px Inter');

        // cascade steps
        const csY = legY + 56;
        this._text(ctx, 'Каскад последействия', rx + 12, csY, 'rgba(203,213,225,0.85)', '600 8.5px Inter');
        const steps = [
          { t: '30 с фиксации', d: cm.layer + '-колбочки истощаются', c: cm.main },
          { t: 'белый фон', d: 'сигнал ' + cm.layer + ' слабее', c: '#fbbf24' },
          { t: 'образ', d: 'мозг видит ' + (s.e4Color === 'red' ? 'циан' : s.e4Color === 'green' ? 'пурпур' : 'жёлтый'), c: cm.comp }
        ];
        const curStep = s.e4Phase === 'fix' ? 0 : s.e4Phantom > 0.5 ? 2 : 1;
        steps.forEach((q, i) => {
          const yy = csY + 20 + i * 38;
          const on = i === curStep;
          ctx.beginPath(); ctx.arc(rx + 18, yy + 5, 4, 0, Math.PI * 2);
          ctx.fillStyle = on ? q.c : 'rgba(148,163,184,0.3)'; ctx.fill();
          if (i < 2) {
            ctx.beginPath(); ctx.moveTo(rx + 18, yy + 10); ctx.lineTo(rx + 18, yy + 31);
            ctx.strokeStyle = 'rgba(148,163,184,0.25)'; ctx.lineWidth = 1; ctx.stroke();
          }
          this._text(ctx, q.t, rx + 30, yy + 2, on ? q.c : 'rgba(203,213,225,0.85)', '600 8.5px Inter');
          this._text(ctx, q.d, rx + 30, yy + 16, on ? 'rgba(226,232,240,0.9)' : 'rgba(148,163,184,0.7)', '500 8px Inter');
        });

        // field footer hint
        this.rr(ctx, fieldX + 14, fieldY + fieldH - 52, fieldW - 28, 36, 8);
        ctx.fillStyle = s.e4Phase === 'fix' ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.06)'; ctx.fill();
        this._text(ctx, s.e4Phase === 'fix' ? 'Не мигайте · взгляд на крестике' : 'Фантом исчезает по мере ресинтеза', fieldX + fieldW / 2, fieldY + fieldH - 30, s.e4Phase === 'fix' ? 'rgba(203,213,225,0.75)' : 'rgba(30,41,59,0.65)', '600 9px Inter', 'center');
      }

      // ===================== EXPERIMENT 5 =====================
      drawExp5(ctx, st) {
        const s = this.sim;
        const pad = 14, head = 34;
        const left = st.x + pad, top = st.y + head;
        const fieldW = st.w * 0.56 - 18, fieldH = st.h - head - 26;
        const fx = left, fy = top;
        const cx = fx + fieldW / 2, cy = fy + fieldH / 2;
        this._e5Center = { x: cx, y: cy };
        const micro = s.e5Micro;
        const jx = Math.sin(this.time * 60) * 8 * micro;
        const jy = Math.cos(this.time * 47) * 5 * micro;

        this._text(ctx, 'Опыт 5 · Эффект Трокслера', left, st.y + 21, '#00f0ff', '700 12px Inter');
        this._text(ctx, s.e5Hold ? 'фиксация · ' + s.e5HoldT.toFixed(1) + ' с' : 'взгляд свободен', st.x + st.w - pad, st.y + 21, s.e5Hold ? '#fbbf24' : '#34d399', '600 10px Fira Code', 'right');

        this.rr(ctx, fx, fy, fieldW, fieldH, 12);
        ctx.fillStyle = 'rgba(15,23,42,0.6)'; ctx.fill();
        ctx.strokeStyle = 'rgba(148,163,184,0.22)'; ctx.lineWidth = 1; ctx.stroke();

        // patches
        const patches = [
          { x: fx + fieldW * 0.22, y: fy + fieldH * 0.22, c: '#f9a8d4' },
          { x: fx + fieldW * 0.78, y: fy + fieldH * 0.22, c: '#a7f3d0' },
          { x: fx + fieldW * 0.22, y: fy + fieldH * 0.78, c: '#c4b5fd' },
          { x: fx + fieldW * 0.78, y: fy + fieldH * 0.78, c: '#fde68a' }
        ];
        patches.forEach(p => {
          ctx.save();
          ctx.globalAlpha = 0.15 + 0.85 * s.e5Fade;
          ctx.beginPath(); ctx.arc(p.x + jx, p.y + jy, Math.min(fieldW, fieldH) * 0.085, 0, Math.PI * 2);
          ctx.fillStyle = p.c; ctx.fill();
          ctx.restore();
        });

        // fixation cross
        ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx - 12, cy); ctx.lineTo(cx + 12, cy); ctx.moveTo(cx, cy - 12); ctx.lineTo(cx, cy + 12); ctx.stroke();
        ctx.beginPath(); ctx.arc(cx, cy, 22, 0, Math.PI * 2);
        ctx.strokeStyle = s.e5Hold ? 'rgba(251,191,36,0.7)' : 'rgba(148,163,184,0.35)'; ctx.stroke();
        // progress
        const frac = Math.min(1, s.e5HoldT / 15);
        ctx.beginPath(); ctx.arc(cx, cy, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
        ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3; ctx.stroke();

        this._text(ctx, s.e5Hold ? 'удерживайте взгляд на кресте' : 'нажмите и удерживайте «фиксацию»', cx, fy + fieldH - 16, 'rgba(203,213,225,0.75)', '500 9px Inter', 'center');
        this._text(ctx, 'смотрите на крест · цветные пятна — на периферии', cx, fy + 22, 'rgba(148,163,184,0.7)', '500 9px Inter', 'center');

        // retina panel
        const rx = fx + fieldW + 14, ry = top, rw = st.x + st.w - pad - rx, rh = fieldH;
        this._panel(ctx, rx, ry, rw, rh, 'Сетчатка · адаптация', 'rgba(52,211,153,0.3)');
        this.drawEyeFront(ctx, rx + rw / 2, ry + 62, Math.min(rw * 0.2, 34), { pupil: 4, mm: false, label: '' });
        // spikes
        this._text(ctx, 'спайки периферии', rx + 12, ry + 116, 'rgba(148,163,184,0.8)', '600 8.5px Inter');
        this.drawSpikes(ctx, rx + 12, ry + 124, rw - 26, 30, s.e5Spikes, s.e5Spikes < 0.4 ? '#64748b' : '#34d399');

        // retina map
        const mx = rx + rw / 2, my = ry + 268, mr = Math.min(rw * 0.32, 72);
        ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(15,23,42,0.85)'; ctx.fill();
        ctx.strokeStyle = 'rgba(148,163,184,0.3)'; ctx.lineWidth = 1; ctx.stroke();
        [0.45, 0.72, 1].forEach(k => {
          ctx.beginPath(); ctx.arc(mx, my, mr * k, 0, Math.PI * 2);
          ctx.strokeStyle = k === 1 ? 'rgba(148,163,184,0.22)' : 'rgba(148,163,184,0.12)';
          ctx.stroke();
        });
        const retPatches = [
          { dx: -1, dy: -1, c: '#f9a8d4' }, { dx: 1, dy: -1, c: '#a7f3d0' },
          { dx: -1, dy: 1, c: '#c4b5fd' }, { dx: 1, dy: 1, c: '#fde68a' }
        ];
        retPatches.forEach(p => {
          const px = mx + p.dx * mr * 0.55, py = my + p.dy * mr * 0.55;
          ctx.beginPath(); ctx.arc(px, py, mr * 0.2, 0, Math.PI * 2);
          ctx.fillStyle = p.c;
          ctx.globalAlpha = 0.12 + 0.78 * s.e5Fade; ctx.fill(); ctx.globalAlpha = 1;
          ctx.strokeStyle = 'rgba(15,23,42,0.35)'; ctx.stroke();
        });
        ctx.beginPath(); ctx.arc(mx, my, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#fbbf24'; ctx.fill();
        this._text(ctx, 'фовеа', mx, my + 20, '#fbbf24', '600 7.5px Inter', 'center');
        this._text(ctx, 'периферия', mx, my - mr - 8, 'rgba(148,163,184,0.8)', '600 8px Inter', 'center');
        this._text(ctx, s.e5Fade < 0.4 ? 'пятна растворились' : 'пятна видны', mx, my + mr + 16, s.e5Fade < 0.4 ? '#fbbf24' : '#34d399', '600 8px Inter', 'center');

        // adaptation curve
        const chX = rx + 26, chY = ry + 382, chW = rw - 42, chH = 104;
        this._text(ctx, 'Чувствительность периферии', rx + 12, chY - 10, 'rgba(203,213,225,0.85)', '600 8.5px Inter');
        ctx.beginPath(); ctx.moveTo(chX, chY); ctx.lineTo(chX, chY + chH); ctx.lineTo(chX + chW, chY + chH);
        ctx.strokeStyle = 'rgba(148,163,184,0.3)'; ctx.lineWidth = 1; ctx.stroke();
        [5, 10, 15].forEach(sec => {
          const xx = chX + chW * sec / 15;
          ctx.beginPath(); ctx.moveTo(xx, chY); ctx.lineTo(xx, chY + chH);
          ctx.strokeStyle = 'rgba(148,163,184,0.1)'; ctx.stroke();
          this._text(ctx, sec + ' с', xx, chY + chH + 12, 'rgba(148,163,184,0.6)', '500 7px Fira Code', 'center');
        });
        ctx.beginPath();
        for (let i = 0; i <= 60; i++) {
          const t = i / 60;
          const sens = 0.15 + 0.85 * Math.exp(-t * 4.2);
          const xx = chX + chW * t, yy = chY + chH * (1 - sens);
          if (i === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
        }
        ctx.strokeStyle = 'rgba(52,211,153,0.65)'; ctx.lineWidth = 1.6; ctx.stroke();
        const mt = s.e5Hold ? Math.min(1, s.e5HoldT / 15) : 0;
        const msens = 0.15 + 0.85 * Math.exp(-mt * 4.2);
        const mxx = chX + chW * mt, myy = chY + chH * (1 - msens);
        ctx.beginPath(); ctx.arc(mxx, myy, 4, 0, Math.PI * 2);
        ctx.fillStyle = s.e5Hold ? '#fbbf24' : '#34d399'; ctx.fill();
        ctx.strokeStyle = 'rgba(15,23,42,0.8)'; ctx.lineWidth = 1; ctx.stroke();
        this._text(ctx, 'порог', chX + 4, chY + chH * 0.72, 'rgba(148,163,184,0.5)', '500 7px Inter');
        ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(chX, chY + chH * 0.68); ctx.lineTo(chX + chW, chY + chH * 0.68);
        ctx.strokeStyle = 'rgba(148,163,184,0.25)'; ctx.stroke(); ctx.setLineDash([]);
        this._text(ctx, 'микросаккада сбрасывает кривую', rx + 12, chY + chH + 30, 'rgba(148,163,184,0.65)', '500 8px Inter');

        // adaptation bar
        const barY = ry + rh - 88;
        this._text(ctx, 'адаптация периферии', rx + 12, barY - 7, 'rgba(148,163,184,0.85)', '600 8.5px Inter');
        this.rr(ctx, rx + 12, barY, rw - 26, 7, 4);
        ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fill();
        ctx.fillStyle = '#fbbf24';
        this.rr(ctx, rx + 12, barY, (rw - 26) * (1 - s.e5Fade), 7, 4); ctx.fill();
        this._text(ctx, Math.round((1 - s.e5Fade) * 100) + '%', rx + rw - 14, barY + 19, '#fbbf24', '700 9px Fira Code', 'right');
        this._text(ctx, 'микросаккада ' + (s.e5Micro > 0 ? '↺ сброс' : '—'), rx + 12, barY + 19, '#a7f3d0', '600 9px Inter');
        this._text(ctx, 'фовеа обновляется постоянно', rx + 12, barY + 42, 'rgba(148,163,184,0.65)', '500 8px Inter');
      }

      // ===================== EXPERIMENT 6 =====================
      drawExp6(ctx, st) {
        const s = this.sim;
        const pad = 14, head = 34;
        const left = st.x + pad, top = st.y + head;
        const sceneW = st.w, sceneH = st.h;
        const cx = st.x + st.w * 0.46, cy = top + 140;
        const gapPx = 24 + ((s.e6Gap - 1.5) / 0.5) * 46;
        const rodH = Math.min(250, sceneH * 0.4);
        const phantom = this.clamp((s.e6Focus - 0.42) / 0.48, 0, 1);
        this._e6Center = { x: cx, y: cy };

        this._text(ctx, 'Опыт 6 · Иллюзия сосиски', left, st.y + 21, '#00f0ff', '700 12px Inter');
        this._text(ctx, 'зазор ' + s.e6Gap.toFixed(2) + ' см · ' + (s.e6Focus > 0.6 ? 'фокус вдаль' : 'фокус ближе'), st.x + st.w - pad, st.y + 21, '#a78bfa', '600 10px Fira Code', 'right');

        // background depth
        const grd = ctx.createLinearGradient(0, top, 0, top + rodH + 160);
        grd.addColorStop(0, 'rgba(15,23,42,0.2)'); grd.addColorStop(1, 'rgba(2,6,14,0.7)');
        ctx.fillStyle = grd; ctx.fillRect(left, top + 6, sceneW - pad * 2, rodH + 120);

        // phantom cylinder
        if (phantom > 0.02) {
          ctx.save();
          ctx.globalAlpha = phantom * 0.8;
          const px = cx - gapPx / 2 - 8, pw = gapPx + 16;
          const grd2 = ctx.createLinearGradient(px, 0, px + pw, 0);
          grd2.addColorStop(0, 'rgba(0,240,255,0.08)');
          grd2.addColorStop(0.5, 'rgba(0,240,255,0.68)');
          grd2.addColorStop(1, 'rgba(0,240,255,0.08)');
          this.rr(ctx, px, cy - rodH / 2, pw, rodH, pw / 2);
          ctx.fillStyle = grd2; ctx.fill();
          ctx.strokeStyle = 'rgba(0,240,255,0.6)'; ctx.lineWidth = 1.2; ctx.setLineDash([4,4]); ctx.stroke(); ctx.setLineDash([]);
          ctx.beginPath(); ctx.ellipse(cx, cy - rodH / 2, pw / 2, 7, 0, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(0,240,255,0.16)'; ctx.fill();
          ctx.strokeStyle = 'rgba(0,240,255,0.7)'; ctx.setLineDash([4,4]); ctx.stroke(); ctx.setLineDash([]);
          ctx.beginPath(); ctx.ellipse(cx, cy + rodH / 2, pw / 2, 7, 0, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(0,240,255,0.16)'; ctx.fill();
          ctx.strokeStyle = 'rgba(0,240,255,0.7)'; ctx.setLineDash([4,4]); ctx.stroke(); ctx.setLineDash([]);
          ctx.restore();
          this._text(ctx, 'фантомный цилиндр', cx, cy - rodH / 2 - 12, '#00f0ff', '700 9.5px Inter', 'center');
        }

        // rods
        [-1, 1].forEach(side => {
          const rx2 = cx + side * (gapPx / 2 + 3);
          ctx.save();
          this.rr(ctx, rx2 - 4, cy - rodH / 2, 8, rodH, 4);
          const rg = ctx.createLinearGradient(rx2 - 4, 0, rx2 + 4, 0);
          rg.addColorStop(0, '#64748b'); rg.addColorStop(0.45, '#e2e8f0'); rg.addColorStop(1, '#475569');
          ctx.fillStyle = rg; ctx.fill();
          ctx.restore();
          ctx.beginPath(); ctx.arc(rx2, cy - rodH / 2 - 9, 6, 0, Math.PI * 2);
          ctx.fillStyle = '#38bdf8'; ctx.fill();
          ctx.beginPath(); ctx.arc(rx2, cy + rodH / 2 + 9, 6, 0, Math.PI * 2);
          ctx.fillStyle = '#38bdf8'; ctx.fill();
        });
        this._text(ctx, 'два лабораторных стержня · зазор ' + s.e6Gap.toFixed(2) + ' см', cx, cy + rodH / 2 + 30, 'rgba(203,213,225,0.8)', '600 9.5px Inter', 'center');

        // explanation chain
        const cardY = cy + rodH / 2 + 54;
        const cards = [
          { n: '1', t: 'Зазор 1,5–2,0 см', d: 'стержни как маркеры', c: '#38bdf8' },
          { n: '2', t: 'Фокус вдаль', d: 'оси расходятся', c: '#a78bfa' },
          { n: '3', t: 'Диспаратность', d: 'мозг достраивает цилиндр', c: '#00f0ff' }
        ];
        const cw = (st.w - pad * 2 - 16) / 3;
        cards.forEach((c, i) => {
          const x = left + i * (cw + 8);
          this.rr(ctx, x, cardY, cw, 64, 8);
          ctx.fillStyle = i === 2 && phantom > 0.3 ? 'rgba(0,240,255,0.1)' : 'rgba(255,255,255,0.035)'; ctx.fill();
          ctx.strokeStyle = i === 2 && phantom > 0.3 ? 'rgba(0,240,255,0.45)' : 'rgba(148,163,184,0.18)'; ctx.lineWidth = 1; ctx.stroke();
          ctx.beginPath(); ctx.arc(x + 16, cardY + 18, 9, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(8,14,26,0.9)'; ctx.fill(); ctx.strokeStyle = c.c; ctx.lineWidth = 1.4; ctx.stroke();
          this._text(ctx, c.n, x + 16, cardY + 22, c.c, '700 9px Fira Code', 'center');
          this._text(ctx, c.t, x + 32, cardY + 22, c.c, '700 9px Inter');
          this._text(ctx, c.d, x + 10, cardY + 44, 'rgba(203,213,225,0.72)', '500 8px Inter');
        });

        // optical top view bottom
        const oy = top + st.h * 0.66;
        const e1x = st.x + st.w * 0.2, e2x = st.x + st.w * 0.34;
        this._text(ctx, 'Вид сверху · диспаратность', left, oy - 8, 'rgba(167,139,250,0.9)', '700 9.5px Inter');
        const acc = s.e6Focus;
        this.drawEyeTop(ctx, e1x, oy + 52, 30, { acc: acc, axis: 0.08 * (1 - acc), label: 'правый' });
        this.drawEyeTop(ctx, e2x, oy + 52, 30, { acc: acc, axis: -0.08 * (1 - acc), label: 'левый' });

        // retinal projection
        const rx = st.x + st.w * 0.56, ry = oy + 4;
        this._panel(ctx, rx, ry, st.w * 0.4, 120, 'Проекции на сетчатки');
        const drawRet = (x, y, flip) => {
          ctx.beginPath(); ctx.arc(x, y, 28, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(52,211,153,0.6)'; ctx.lineWidth = 1.4; ctx.stroke();
          const off = 8 * phantom;
          ctx.beginPath(); ctx.arc(x + (flip ? -off : off), y, 4, 0, Math.PI * 2); ctx.fillStyle = '#f472b6'; ctx.fill();
          ctx.beginPath(); ctx.arc(x + (flip ? off : -off), y, 4, 0, Math.PI * 2); ctx.fillStyle = '#38bdf8'; ctx.fill();
        };
        drawRet(rx + 60, ry + 60, false);
        drawRet(rx + 160, ry + 60, true);
        this._text(ctx, 'L', rx + 22, ry + 60, 'rgba(148,163,184,0.7)', '600 9px Fira Code', 'center');
        this._text(ctx, 'R', rx + 122, ry + 60, 'rgba(148,163,184,0.7)', '600 9px Fira Code', 'center');
        this._text(ctx, phantom > 0.3 ? 'диспаратные точки → фузия' : 'корреспондирующие точки', rx + 10, ry + 104, phantom > 0.3 ? '#00f0ff' : 'rgba(148,163,184,0.7)', '600 9px Inter');

        this._text(ctx, 'Фокус вдаль → хрусталики плоские → оси расходятся → мозг достраивает цилиндр.', left, st.y + st.h - 14, 'rgba(148,163,184,0.8)', '500 9px Inter');
      }

      // ===================== EXPERIMENT 7 =====================
      drawExp7(ctx, st) {
        const s = this.sim;
        const pad = 14, head = 34;
        const left = st.x + pad, top = st.y + head;
        const leftW = st.w * 0.56;
        const fieldH = st.h - head - 34;
        const cx = left + leftW * 0.5, cy = top + fieldH * 0.68;
        const R = Math.min(leftW * 0.46, fieldH * 0.5);
        const angle = s.e7Angle;
        this._e7Geo = { cx: cx, cy: cy, R: R };
        const colorMap = { red: '#ef4444', green: '#22c55e', blue: '#3b82f6', yellow: '#eab308' };
        const color = colorMap[s.e7Color] || '#ef4444';
        const thr = (s.e7Color === 'blue' || s.e7Color === 'yellow') ? 45 : 28;
        const status = angle > 65 ? 'gray' : (angle > thr ? 'contour' : 'color');
        const statusText = status === 'gray' ? 'серое пятно' : status === 'contour' ? 'контур без цвета' : 'цвет распознан';
        const statusColor = status === 'gray' ? '#94a3b8' : status === 'contour' ? '#fbbf24' : '#34d399';

        this._text(ctx, 'Опыт 7 · Периферическое цветовое зрение', left, st.y + 21, '#00f0ff', '700 12px Inter');
        this._text(ctx, angle.toFixed(0) + '° · ' + statusText, st.x + st.w - pad, st.y + 21, statusColor, '700 10.5px Inter', 'right');

        // quadrant field
        this.rr(ctx, left, top, leftW, fieldH, 12);
        ctx.fillStyle = 'rgba(9,14,24,0.65)'; ctx.fill();
        ctx.strokeStyle = 'rgba(148,163,184,0.2)'; ctx.lineWidth = 1; ctx.stroke();

        // perception preview
        const pvW = Math.min(258, leftW - 32), pvX = left + (leftW - pvW) / 2, pvY = top + 16;
        this.rr(ctx, pvX, pvY, pvW, 120, 10);
        ctx.fillStyle = 'rgba(15,23,42,0.7)'; ctx.fill();
        ctx.strokeStyle = 'rgba(148,163,184,0.18)'; ctx.lineWidth = 1; ctx.stroke();
        this._text(ctx, 'Что видит пациент', pvX + 10, pvY + 18, 'rgba(203,213,225,0.85)', '600 9px Inter');
        const sampX = pvX + 48, sampY = pvY + 72;
        if (status === 'gray') {
          const gg = ctx.createRadialGradient(sampX, sampY, 4, sampX, sampY, 26);
          gg.addColorStop(0, 'rgba(148,163,184,0.55)'); gg.addColorStop(1, 'rgba(148,163,184,0)');
          ctx.beginPath(); ctx.arc(sampX, sampY, 27, 0, Math.PI * 2); ctx.fillStyle = gg; ctx.fill();
        } else if (status === 'contour') {
          ctx.beginPath(); ctx.arc(sampX, sampY, 23, 0, Math.PI * 2);
          ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 1.6; ctx.setLineDash([3,3]); ctx.stroke(); ctx.setLineDash([]);
          ctx.fillStyle = 'rgba(148,163,184,0.08)'; ctx.fill();
        } else {
          ctx.beginPath(); ctx.arc(sampX, sampY, 23, 0, Math.PI * 2);
          ctx.fillStyle = color; ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.2; ctx.stroke();
        }
        this._text(ctx, status === 'gray' ? 'размытое серое пятно' : status === 'contour' ? 'контур без цвета' : 'цвет распознан', pvX + 88, pvY + 60, statusColor, '700 9px Inter');
        this._text(ctx, status === 'gray' ? 'палочки · низкая острота' : status === 'contour' ? 'края, но не оттенок' : 'колбочки макулы', pvX + 88, pvY + 78, 'rgba(148,163,184,0.8)', '500 8px Inter');
        this._text(ctx, 'порог ' + thr + '° · ' + (s.e7Color === 'blue' || s.e7Color === 'yellow' ? 'S-канал' : 'M/L-канал'), pvX + 10, pvY + 108, 'rgba(0,240,255,0.75)', '600 8px Fira Code');

        // fixation
        ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fillStyle = '#e2e8f0'; ctx.fill();
        this._text(ctx, 'фиксация', cx, cy + 18, 'rgba(148,163,184,0.7)', '500 8.5px Inter', 'center');

        // arc grid
        for (let a = 0; a <= 90; a += 15) {
          const rad = a * Math.PI / 180;
          ctx.beginPath(); ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(rad) * R, cy - Math.sin(rad) * R);
          ctx.strokeStyle = 'rgba(148,163,184,0.12)'; ctx.lineWidth = 1; ctx.stroke();
        }
        for (let r = R * 0.25; r <= R; r += R * 0.25) {
          ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, 0);
          ctx.strokeStyle = 'rgba(148,163,184,0.12)'; ctx.stroke();
        }
        // threshold bands
        const bands = [
          { from: 90, to: 65, c: 'rgba(148,163,184,0.45)' },
          { from: 65, to: thr, c: 'rgba(251,191,36,0.5)' },
          { from: thr, to: 0, c: 'rgba(52,211,153,0.5)' }
        ];
        bands.forEach(b => {
          ctx.beginPath();
          ctx.arc(cx, cy, R + 2, -b.from * Math.PI / 180, -b.to * Math.PI / 180);
          ctx.strokeStyle = b.c; ctx.lineWidth = 7; ctx.stroke();
        });
        // arc rim
        ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2, 0);
        ctx.strokeStyle = 'rgba(0,240,255,0.4)'; ctx.lineWidth = 2; ctx.stroke();
        // degree labels
        for (let a = 0; a <= 90; a += 15) {
          const rad = a * Math.PI / 180;
          const lx = cx + Math.cos(rad) * (R + 26), ly = cy - Math.sin(rad) * (R + 26);
          this._text(ctx, a + '°', lx, ly + 3, 'rgba(148,163,184,0.7)', '500 8px Fira Code', 'center');
        }
        // zones
        ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2, 0);
        ctx.lineTo(cx, cy); ctx.closePath();
        ctx.fillStyle = 'rgba(148,163,184,0.03)'; ctx.fill();

        // marker
        const rad = angle * Math.PI / 180;
        const mx = cx + Math.cos(rad) * R, my = cy - Math.sin(rad) * R;
        const drawColor = color;
        ctx.save();
        ctx.beginPath(); ctx.arc(mx, my, 13, 0, Math.PI * 2);
        ctx.fillStyle = drawColor + (status === 'contour' ? '22' : 'cc'); ctx.fill();
        ctx.strokeStyle = drawColor; ctx.lineWidth = 2; ctx.stroke();
        if (status === 'contour') {
          ctx.beginPath(); ctx.arc(mx, my, 9, 0, Math.PI * 2);
          ctx.strokeStyle = color; ctx.lineWidth = 1.4; ctx.setLineDash([2,2]); ctx.stroke(); ctx.setLineDash([]);
        }
        ctx.restore();

        // threshold legend
        const ly = top + fieldH - 26;
        const items = [
          { c: '#94a3b8', t: '90–65°: яркость/движение' },
          { c: '#fbbf24', t: '65–' + thr + '°: контур' },
          { c: '#34d399', t: '≤' + thr + '°: цвет' }
        ];
        items.forEach((it, i) => {
          const yy = ly - 18 + i * 13;
          ctx.beginPath(); ctx.arc(left + 12, yy - 3, 3, 0, Math.PI * 2); ctx.fillStyle = it.c; ctx.fill();
          this._text(ctx, it.t, left + 21, yy, 'rgba(203,213,225,0.8)', '500 8.5px Inter');
        });

        // retina panel
        const rx = left + leftW + 12, ry = top, rw = st.x + st.w - pad - rx, rh = fieldH;
        this._panel(ctx, rx, ry, rw, rh, 'Сетчатка · палочки → колбочки', 'rgba(52,211,153,0.3)');
        const rcx = rx + rw / 2, rcy = ry + rh * 0.4, rr = Math.min(rw * 0.32, 76);
        // retina dome
        ctx.beginPath(); ctx.arc(rcx, rcy, rr, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(248,113,113,0.08)'; ctx.fill();
        ctx.strokeStyle = 'rgba(248,113,113,0.35)'; ctx.stroke();
        // rods periphery
        for (let i = 0; i < 90; i++) {
          const a = (i / 90) * Math.PI * 2;
          const rad2 = rr * (0.72 + (i % 5) * 0.05);
          ctx.beginPath(); ctx.arc(rcx + Math.cos(a) * rad2, rcy + Math.sin(a) * rad2, 1.2, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(148,163,184,0.5)'; ctx.fill();
        }
        // cone macula
        for (let i = 0; i < 42; i++) {
          const a = (i / 42) * Math.PI * 2;
          const rad2 = rr * 0.3 * Math.sqrt((i % 7) / 7);
          ctx.beginPath(); ctx.arc(rcx + Math.cos(a) * rad2, rcy + Math.sin(a) * rad2, 1.6, 0, Math.PI * 2);
          ctx.fillStyle = '#fbbf24'; ctx.fill();
        }
        // projection marker
        const prad = 0.3 + (angle / 90) * 0.7;
        const px = rcx + Math.cos(rad) * rr * prad, py = rcy - Math.sin(rad) * rr * prad;
        ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fillStyle = drawColor; ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.4; ctx.stroke();
        this._text(ctx, 'палочки (периферия)', rcx, rcy + rr + 18, 'rgba(148,163,184,0.8)', '600 8.5px Inter', 'center');
        this._text(ctx, 'макула / колбочки', rcx, rcy + rr + 31, 'rgba(251,191,36,0.9)', '600 8.5px Inter', 'center');

        // color sensitivity note
        this._text(ctx, 'S (синий) и M/L (жёлтый) каналы', rx + 12, ry + rh - 42, 'rgba(203,213,225,0.8)', '500 8.5px Inter');
        this._text(ctx, 'распознаются раньше R/G', rx + 12, ry + rh - 30, 'rgba(203,213,225,0.8)', '500 8.5px Inter');
        this._text(ctx, 'порог: ' + thr + '°', rx + rw - 12, ry + rh - 16, statusColor, '700 9.5px Fira Code', 'right');
      }

      // ===================== EXPERIMENT 8 =====================
      drawExp8(ctx, st) {
        const s = this.sim;
        const pad = 14, head = 34;
        const left = st.x + pad, top = st.y + head;
        const diskW = st.w * 0.54, fieldH = st.h - head - 34;
        const cx = left + diskW * 0.5, cy = top + fieldH * 0.38;
        const R = Math.min(diskW * 0.34, fieldH * 0.24);
        this._e8Disk = { x: cx, y: cy, r: R };
        const fused = s.e8Speed >= 13;
        const sx = Math.cos(s.e8Angle);
        const side = sx >= 0 ? 'bird' : 'cage';

        this._text(ctx, 'Опыт 8 · Тауматроп · инерция зрения', left, st.y + 21, '#00f0ff', '700 12px Inter');
        this._text(ctx, s.e8Speed.toFixed(1) + ' об/с · ' + (fused ? 'слияние' : 'отдельные кадры'), st.x + st.w - pad, st.y + 21, fused ? '#34d399' : '#fbbf24', '700 10.5px Fira Code', 'right');

        this.rr(ctx, left, top, diskW, fieldH, 12);
        ctx.fillStyle = 'rgba(9,14,24,0.62)'; ctx.fill();
        ctx.strokeStyle = 'rgba(148,163,184,0.2)'; ctx.lineWidth = 1; ctx.stroke();

        // disk (never collapses to a line; fused view shows both sides)
        const sc = fused ? 1 : 0.72 + 0.28 * Math.abs(sx);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(sc, 1);
        ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2);
        ctx.fillStyle = '#f4f1e8'; ctx.fill();
        ctx.strokeStyle = 'rgba(20,30,45,0.35)'; ctx.lineWidth = 3; ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, R * 0.86, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(20,30,45,0.12)'; ctx.stroke();
        if (fused) {
          ctx.globalAlpha = 0.72;
          this.drawBird(ctx, 0, -R * 0.08, R * 0.54);
          this.drawCage(ctx, 0, R * 0.04, R * 0.6);
          ctx.globalAlpha = 1;
        } else if (side === 'bird') this.drawBird(ctx, 0, 0, R * 0.6);
        else this.drawCage(ctx, 0, 0, R * 0.68);
        ctx.restore();
        this._text(ctx, fused ? 'слияние: птица + клетка' : side === 'bird' ? 'сторона A · птица' : 'сторона B · клетка', cx, cy + R + 26, fused ? '#34d399' : 'rgba(203,213,225,0.8)', '600 9.5px Inter', 'center');
        this._text(ctx, '1 оборот = 2 кадра · птица ↔ клетка', cx, cy + R + 44, 'rgba(148,163,184,0.65)', '500 8.5px Inter', 'center');

        // bottom stats
        const stY = top + fieldH - 112;
        const stats = [
          { v: '2', l: 'кадра за оборот' },
          { v: (0.5 / s.e8Speed).toFixed(2) + ' с', l: 'на один кадр' },
          { v: '12–15', l: 'об/с · порог' }
        ];
        const sw = (diskW - 40) / 3;
        stats.forEach((q, i) => {
          const x = left + 20 + i * sw;
          this._text(ctx, q.v, x + sw / 2 - 4, stY + 24, i === 2 ? '#34d399' : '#00f0ff', '700 16px Fira Code', 'center');
          this._text(ctx, q.l, x + sw / 2 - 4, stY + 42, 'rgba(148,163,184,0.75)', '500 8px Inter', 'center');
        });

        // motion blur arcs
        if (s.e8Speed > 6) {
          ctx.save();
          ctx.globalAlpha = Math.min(0.35, (s.e8Speed - 6) / 40);
          for (let i = 0; i < 4; i++) {
            ctx.beginPath(); ctx.arc(cx, cy - R - 12 - i * 5, R * 0.6, Math.PI * 0.15, Math.PI * 0.85);
            ctx.strokeStyle = '#00f0ff'; ctx.lineWidth = 1.4; ctx.stroke();
          }
          ctx.restore();
        }

        // persistence panel
        const rx = left + diskW + 12, ry = top, rw = st.x + st.w - pad - rx, rh = fieldH;
        this._panel(ctx, rx, ry, rw, rh, 'Персистенция фоторецепторов', 'rgba(0,240,255,0.3)');
        this.drawEyeFront(ctx, rx + rw / 2, ry + 64, Math.min(rw * 0.2, 34), { pupil: 4, mm: false });
        // persistence bar 50-100ms
        const barY = ry + 128, barW = rw - 26;
        this._text(ctx, 'время удержания следа', rx + 13, barY - 8, 'rgba(148,163,184,0.8)', '600 8.5px Inter');
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        this.rr(ctx, rx + 13, barY, barW, 10, 5); ctx.fill();
        const persist = 60;
        ctx.fillStyle = '#00f0ff';
        this.rr(ctx, rx + 13, barY, barW * (persist / 100), 10, 5); ctx.fill();
        this._text(ctx, '≈' + persist + ' мс', rx + rw - 13, barY + 24, '#00f0ff', '700 9.5px Fira Code', 'right');

        // persistence decay curve
        const chX = rx + 22, chY = ry + 196, chW = rw - 36, chH = 104;
        this._text(ctx, 'След после вспышки', rx + 13, chY - 8, 'rgba(203,213,225,0.85)', '600 8.5px Inter');
        ctx.beginPath(); ctx.moveTo(chX, chY); ctx.lineTo(chX, chY + chH); ctx.lineTo(chX + chW, chY + chH);
        ctx.strokeStyle = 'rgba(148,163,184,0.3)'; ctx.lineWidth = 1; ctx.stroke();
        [30, 60, 90, 120].forEach(ms => {
          const xx = chX + chW * ms / 120;
          ctx.beginPath(); ctx.moveTo(xx, chY); ctx.lineTo(xx, chY + chH);
          ctx.strokeStyle = 'rgba(148,163,184,0.1)'; ctx.stroke();
          this._text(ctx, ms, xx, chY + chH + 12, 'rgba(148,163,184,0.6)', '500 7px Fira Code', 'center');
        });
        ctx.beginPath();
        for (let i = 0; i <= 60; i++) {
          const t = i / 60, ms = t * 120;
          const yy = chY + chH * (1 - Math.exp(-ms / 25) * 0.95);
          const xx = chX + chW * t;
          if (i === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
        }
        ctx.strokeStyle = 'rgba(0,240,255,0.7)'; ctx.lineWidth = 1.6; ctx.stroke();
        const mx2 = chX + chW * persist / 120;
        const my2 = chY + chH * (1 - Math.exp(-persist / 25) * 0.95);
        ctx.beginPath(); ctx.arc(mx2, my2, 4, 0, Math.PI * 2); ctx.fillStyle = '#00f0ff'; ctx.fill();

        // two frames -> one percept
        const cardY = ry + 360;
        this.rr(ctx, rx + 12, cardY, rw - 24, 104, 8);
        ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.fill();
        ctx.strokeStyle = 'rgba(148,163,184,0.15)'; ctx.stroke();
        this._text(ctx, '2 кадра за оборот → 1 образ', rx + 20, cardY + 18, 'rgba(203,213,225,0.85)', '600 8.5px Inter');
        [['#f4f1e8', 'A'], ['#f4f1e8', 'B']].forEach((d, i) => {
          const dx = rx + 38 + i * 74, dy = cardY + 56;
          ctx.beginPath(); ctx.arc(dx, dy, 20, 0, Math.PI * 2);
          ctx.fillStyle = d[0]; ctx.fill(); ctx.strokeStyle = 'rgba(20,30,45,0.35)'; ctx.stroke();
          if (i === 0) this.drawBird(ctx, dx, dy, 13); else this.drawCage(ctx, dx, dy, 14);
          this._text(ctx, d[1], dx, dy + 34, 'rgba(148,163,184,0.8)', '600 7.5px Fira Code', 'center');
        });
        this._text(ctx, '+', rx + 75, cardY + 60, 'rgba(203,213,225,0.6)', '700 12px Inter', 'center');
        this._text(ctx, '→', rx + 148, cardY + 60, '#34d399', '700 12px Inter', 'center');
        this.drawBird(ctx, rx + 184, cardY + 50, 9);
        this.drawCage(ctx, rx + 184, cardY + 62, 12);

        // CFF gauge
        const gy = ry + rh - 44;
        this._text(ctx, 'порог слияния 12–15 об/с', rx + 13, gy - 8, 'rgba(148,163,184,0.8)', '600 8.5px Inter');
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        this.rr(ctx, rx + 13, gy, barW, 8, 4); ctx.fill();
        const frac = this.clamp((s.e8Speed - 1) / 24, 0, 1);
        ctx.fillStyle = fused ? '#34d399' : '#fbbf24';
        this.rr(ctx, rx + 13, gy, barW * frac, 8, 4); ctx.fill();
        ctx.beginPath(); ctx.moveTo(rx + 13 + barW * (12 / 25), gy - 3); ctx.lineTo(rx + 13 + barW * (12 / 25), gy + 11);
        ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.stroke();
        this._text(ctx, fused ? 'мозг видит одну сцену' : 'видны два кадра', rx + 13, gy + 24, fused ? '#34d399' : '#fbbf24', '600 9px Inter');
      }

      drawBird(ctx, x, y, r) {
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = '#1f2937';
        ctx.beginPath(); ctx.ellipse(0, 5, r * 0.72, r * 0.46, -0.12, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(r * 0.46, -r * 0.32, r * 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.moveTo(r * 0.7, -r * 0.38); ctx.lineTo(r * 0.96, -r * 0.28); ctx.lineTo(r * 0.7, -r * 0.2); ctx.closePath(); ctx.fillStyle = '#f59e0b'; ctx.fill();
        ctx.beginPath(); ctx.arc(r * 0.55, -r * 0.4, r * 0.035, 0, Math.PI * 2); ctx.fillStyle = '#f8fafc'; ctx.fill();
        ctx.beginPath(); ctx.ellipse(-r * 0.1, 0, r * 0.42, r * 0.2, 0.3, 0, Math.PI * 2); ctx.fillStyle = '#334155'; ctx.fill();
        ctx.beginPath(); ctx.moveTo(-r * 0.6, 0); ctx.lineTo(-r * 1.0, -r * 0.22); ctx.lineTo(-r * 0.9, r * 0.2); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = r * 0.05;
        ctx.beginPath(); ctx.moveTo(-r * 0.05, r * 0.4); ctx.lineTo(-r * 0.1, r * 0.54); ctx.moveTo(r * 0.15, r * 0.4); ctx.lineTo(r * 0.2, r * 0.54); ctx.stroke();
        ctx.restore();
      }

      drawCage(ctx, x, y, r) {
        ctx.save();
        ctx.translate(x, y);
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = Math.max(1.4, r * 0.045);
        this.rr(ctx, -r * 0.72, -r * 0.5, r * 1.44, r * 1.05, r * 0.16); ctx.stroke();
        for (let i = -2; i <= 2; i++) {
          const bx = i * r * 0.26;
          ctx.beginPath(); ctx.moveTo(bx, -r * 0.5); ctx.lineTo(bx, r * 0.55); ctx.stroke();
        }
        ctx.beginPath(); ctx.arc(0, -r * 0.5, r * 0.72, Math.PI, 0); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, -r * 0.52, r * 0.1, 0, Math.PI * 2); ctx.fillStyle = '#1f2937'; ctx.fill();
        ctx.restore();
      }

      // ===================== EXPERIMENT 9 =====================
      drawExp9(ctx, st) {
        const s = this.sim;
        const pad = 14, head = 34;
        const left = st.x + pad, top = st.y + head;
        const gridW = Math.min(st.w * 0.62, 380);
        const gridH = gridW;
        const gx = left, gy = top + 26;

        this._text(ctx, 'Опыт 9 · Сетка Амслера и fovea centralis', left, st.y + 21, '#00f0ff', '700 12px Inter');
        this._text(ctx, s.e9Xray ? 'X-Ray: слои 10→3 раздвинуты' : 'фиксация центра', st.x + st.w - pad, st.y + 21, s.e9Xray ? '#34d399' : '#8fa6c4', '600 10px Inter', 'right');

        // Amsler grid
        const n = 10, cell = gridH / n;
        this.rr(ctx, gx, gy, gridW, gridH, 8);
        ctx.fillStyle = '#f4f1e8'; ctx.fill();
        ctx.strokeStyle = 'rgba(20,30,45,0.25)'; ctx.stroke();
        ctx.strokeStyle = 'rgba(30,41,59,0.45)'; ctx.lineWidth = 1;
        for (let i = 0; i <= n; i++) {
          const xx = gx + i * (gridW / n);
          const yy = gy + i * (gridH / n);
          ctx.beginPath(); ctx.moveTo(xx, gy); ctx.lineTo(xx, gy + gridH); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(gx, yy); ctx.lineTo(gx + gridW, yy); ctx.stroke();
        }
        // center fixation dot
        const fcx = gx + gridW / 2, fcy = gy + gridH / 2;
        ctx.beginPath(); ctx.arc(fcx, fcy, 4.5, 0, Math.PI * 2); ctx.fillStyle = '#0f172a'; ctx.fill();
        ctx.beginPath(); ctx.arc(fcx, fcy, 9, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(239,68,68,0.65)'; ctx.lineWidth = 1.2; ctx.stroke();
        this._text(ctx, '10 × 10 см · фиксируйте точку', fcx, gy + gridH + 18, 'rgba(203,213,225,0.8)', '600 9px Inter', 'center');

        // how-to strip under grid
        const hy = gy + gridH + 44, hh = 78;
        const tips = [
          { n: '1', t: 'Закройте один глаз', d: 'смотрите на точку' },
          { n: '2', t: 'Держите 30 см', d: 'не переводите взгляд' },
          { n: '3', t: 'Отметьте искажения', d: 'линии, пятна, выпадения' }
        ];
        const tw = (gridW - 12) / 3;
        tips.forEach((tip, i) => {
          const tx = gx + i * (tw + 6);
          this.rr(ctx, tx, hy, tw, hh, 8);
          ctx.fillStyle = 'rgba(255,255,255,0.035)'; ctx.fill();
          ctx.strokeStyle = 'rgba(148,163,184,0.18)'; ctx.stroke();
          ctx.beginPath(); ctx.arc(tx + 14, hy + 16, 7.5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(8,14,26,0.9)'; ctx.fill();
          ctx.strokeStyle = '#00f0ff'; ctx.lineWidth = 1.2; ctx.stroke();
          this._text(ctx, tip.n, tx + 14, hy + 19, '#00f0ff', '700 7.5px Fira Code', 'center');
          this._text(ctx, tip.t, tx + 25, hy + 19, 'rgba(203,213,225,0.9)', '600 7.5px Inter');
          this._text(ctx, tip.d, tx + 8, hy + 38, 'rgba(148,163,184,0.75)', '500 7px Inter');
          this._text(ctx, 'fovea 1:1:1', tx + 8, hy + 60, 'rgba(52,211,153,0.7)', '500 6.5px Inter');
        });

        // cross-section panel
        const rx = gx + gridW + 12, ry = top + 8, rw = st.x + st.w - pad - rx;
        const rh = st.h - head - 20;
        this._panel(ctx, rx, ry, rw, rh, 'Fovea · 10 слоёв сетчатки', 'rgba(167,139,250,0.35)');
        const secX = rx + 10, secY = ry + 46;
        const labelW = s.e9Xray ? Math.min(70, rw * 0.36) : 10;
        const secW = rw - labelW - 18;
        const bandH = s.e9Xray ? 26 : 24;
        const retinaH = bandH * 10;
        const pitHalf = s.e9Xray ? Math.min(40, secW * 0.24) : Math.min(18, secW * 0.08);
        const cx = secX + secW / 2;
        const layers = [
          { name: '10 · пограничная', color: '#94a3b8' },
          { name: '9 · волокна', color: '#cbd5e1' },
          { name: '8 · ганглиозные', color: '#a78bfa' },
          { name: '7 · внутр. плекс.', color: '#818cf8' },
          { name: '6 · внутр. ядро', color: '#60a5fa' },
          { name: '5 · наруж. плекс.', color: '#38bdf8' },
          { name: '4 · наруж. ядро', color: '#22d3ee' },
          { name: '3 · пограничная', color: '#2dd4bf' },
          { name: '2 · фоторецепторы', color: '#fbbf24' },
          { name: '1 · RPE', color: '#92400e' }
        ];
        // choroid/sclera backing
        ctx.fillStyle = 'rgba(248,113,113,0.08)';
        ctx.fillRect(secX, secY, secW, retinaH + 8);

        layers.forEach((L, i) => {
          const ly = secY + i * bandH;
          const isInner = i <= 7;
          if (s.e9Xray && isInner) {
            // split around foveal pit, edges curve down
            const dip = 14 + i * 3.2;
            ctx.fillStyle = L.color;
            ctx.beginPath();
            ctx.moveTo(secX, ly + 0.5);
            ctx.lineTo(cx - pitHalf, ly + 0.5);
            ctx.quadraticCurveTo(cx - pitHalf + 3, ly + 0.5, cx - pitHalf + 8, ly + dip);
            ctx.lineTo(cx - pitHalf + 8, ly + bandH + dip - 2);
            ctx.lineTo(secX, ly + bandH - 1);
            ctx.closePath(); ctx.fill();
            ctx.beginPath();
            ctx.moveTo(secX + secW, ly + 0.5);
            ctx.lineTo(cx + pitHalf, ly + 0.5);
            ctx.quadraticCurveTo(cx + pitHalf - 3, ly + 0.5, cx + pitHalf - 8, ly + dip);
            ctx.lineTo(cx + pitHalf - 8, ly + bandH + dip - 2);
            ctx.lineTo(secX + secW, ly + bandH - 1);
            ctx.closePath(); ctx.fill();
          } else {
            ctx.fillStyle = L.color;
            ctx.globalAlpha = i === 8 ? 1 : 0.9;
            ctx.fillRect(secX, ly, secW, bandH - 1);
            ctx.globalAlpha = 1;
          }
          if (s.e9Xray) {
            ctx.strokeStyle = 'rgba(15,23,42,0.5)'; ctx.lineWidth = 0.5;
            ctx.beginPath(); ctx.moveTo(secX, ly); ctx.lineTo(secX + secW, ly); ctx.stroke();
            this._text(ctx, L.name, rx + rw - labelW + 1, ly + bandH - 3, 'rgba(203,213,225,0.85)', '500 6.5px Inter');
          }
        });

        // light access
        const beamTop = secY - 20;
        const beamBottom = secY + 8 * bandH + bandH / 2;
        if (s.e9Xray) {
          ctx.save();
          const bg = ctx.createLinearGradient(0, beamTop, 0, beamBottom);
          bg.addColorStop(0, 'rgba(0,240,255,0)'); bg.addColorStop(0.5, 'rgba(0,240,255,0.5)'); bg.addColorStop(1, 'rgba(0,240,255,0.08)');
          ctx.beginPath();
          ctx.moveTo(cx - 12, beamTop); ctx.lineTo(cx + 12, beamTop);
          ctx.lineTo(cx + pitHalf - 8, beamBottom); ctx.lineTo(cx - pitHalf + 8, beamBottom); ctx.closePath();
          ctx.fillStyle = bg; ctx.fill();
          ctx.strokeStyle = 'rgba(0,240,255,0.45)'; ctx.lineWidth = 1; ctx.stroke();
          ctx.restore();
          // arrow
          ctx.beginPath(); ctx.moveTo(cx, beamTop); ctx.lineTo(cx, beamBottom); ctx.strokeStyle = '#00f0ff'; ctx.lineWidth = 1.2; ctx.stroke();
          ctx.beginPath(); ctx.moveTo(cx, beamBottom); ctx.lineTo(cx - 4, beamBottom - 7); ctx.lineTo(cx + 4, beamBottom - 7); ctx.closePath(); ctx.fillStyle = '#00f0ff'; ctx.fill();
          this._text(ctx, 'свет → слой 2', cx, beamTop - 6, '#00f0ff', '700 8.5px Inter', 'center');
        } else {
          this._text(ctx, 'свет проходит 10 → 2', cx, secY - 8, 'rgba(148,163,184,0.7)', '500 8px Inter', 'center');
        }

        // 1:1:1 chain
        {
          const chY = secY + retinaH + 54;
          ctx.globalAlpha = s.e9Xray ? 1 : 0.75;
          this._text(ctx, 'путь сигнала 1 : 1 : 1', rx + rw / 2, chY - 20, s.e9Xray ? '#00f0ff' : 'rgba(148,163,184,0.8)', '700 8.5px Inter', 'center');
          const nodes = [
            { x: cx - 48, name: 'колбочка', color: '#fbbf24' },
            { x: cx, name: 'биполяр', color: '#38bdf8' },
            { x: cx + 48, name: 'ганглиозная', color: '#a78bfa' }
          ];
          nodes.forEach((nd, i) => {
            ctx.beginPath(); ctx.arc(nd.x, chY, 11, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(8,14,26,0.95)'; ctx.fill();
            ctx.strokeStyle = nd.color; ctx.lineWidth = 2; ctx.stroke();
            this._text(ctx, '1', nd.x, chY + 4, nd.color, '700 9px Fira Code', 'center');
            this._text(ctx, nd.name, nd.x, chY + 26, 'rgba(203,213,225,0.85)', '500 7.5px Inter', 'center');
            if (i < nodes.length - 1) {
              const nx = nodes[i + 1].x;
              ctx.beginPath(); ctx.moveTo(nd.x + 13, chY); ctx.lineTo(nx - 13, chY);
              ctx.strokeStyle = 'rgba(0,240,255,0.6)'; ctx.lineWidth = 1.4; ctx.stroke();
            }
          });
          this._text(ctx, 'максимальная острота', cx, chY + 47, 'rgba(148,163,184,0.75)', '500 8px Inter', 'center');
          ctx.globalAlpha = 1;
          if (!s.e9Xray) this._text(ctx, 'включите X-Ray, чтобы раздвинуть слои', rx + rw / 2, chY + 70, 'rgba(148,163,184,0.75)', '500 8px Inter', 'center');

          // foveola note
          const infoY = chY + 88;
          this.rr(ctx, rx + 10, infoY, rw - 20, 86, 8);
          ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.fill();
          ctx.strokeStyle = 'rgba(148,163,184,0.15)'; ctx.stroke();
          this._text(ctx, 'Фовеола', rx + 20, infoY + 17, '#fbbf24', '700 9px Inter');
          this._text(ctx, '1 колбочка → 1 биполяр', rx + 20, infoY + 35, 'rgba(203,213,225,0.85)', '500 8px Inter');
          this._text(ctx, '→ 1 ганглиозная клетка', rx + 20, infoY + 49, 'rgba(203,213,225,0.85)', '500 8px Inter');
          this._text(ctx, 'конвергенция 1:1 · максимум остроты', rx + 20, infoY + 67, 'rgba(52,211,153,0.85)', '600 7.5px Inter');
        }
      }

      // ===================== POINTER =====================
      screenPt(e) {
        const cvs = document.getElementById('render-canvas');
        const r = cvs ? cvs.getBoundingClientRect() : { left: 0, top: 0 };
        return { x: e.clientX - r.left, y: e.clientY - r.top };
      }

      inStage(p) {
        const st = this._stage;
        return p.x >= st.x && p.x <= st.x + st.w && p.y >= st.y && p.y <= st.y + st.h;
      }

      handlePointerDown(pt, e) {
        const p = e && e.clientX !== undefined ? this.screenPt(e) : pt;
        if (!p) return false;
        this._pointer.x = p.x; this._pointer.y = p.y; this._pointer.down = true;
        this._downPt = p;
        const st = this._stage;
        if (!this.inStage(p)) return false;
        const id = this.activeExperiment;
        const s = this.sim;

        if (id === 1 && p.x < st.x + st.w * 0.62) {
          this._e1Drag = true;
          this._applyE1(p);
          return true;
        }
        if (id === 3) {
          const fx = st.x + this.clamp(s.e3LightX, 0.05, 0.95) * st.w;
          const fy = st.y + this.clamp(s.e3LightY, 0.08, 0.8) * st.h;
          if (Math.hypot(p.x - fx, p.y - fy) < 46) {
            this._e3Drag = true;
            return true;
          }
        }
        if (id === 5) {
          const c = this._e5Center;
          if (c && Math.hypot(p.x - c.x, p.y - c.y) < 90) {
            this._e5Pointer = true;
            this._e5Start = p;
            this.setHold(true);
            return true;
          }
        }
        if (id === 6 && p.x < st.x + st.w * 0.62) {
          this._e6Drag = true;
          this._applyE6(p);
          return true;
        }
        if (id === 7) {
          this._e7Drag = true;
          this._applyE7(p);
          return true;
        }
        if (id === 8) {
          const d = this._e8Disk;
          if (d && Math.hypot(p.x - d.x, p.y - d.y) < d.r + 20) {
            this._runActive = !this._runActive;
            const rl = document.getElementById('practicum-run-label');
            if (rl) rl.textContent = this._runActive ? '⏸ Стоп' : '▶ Вращать диск';
            return true;
          }
        }
        return false;
      }

      handlePointerMove(pt, e) {
        const p = e && e.clientX !== undefined ? this.screenPt(e) : pt;
        if (!p) return false;
        this._pointer.x = p.x; this._pointer.y = p.y;
        const s = this.sim;
        const id = this.activeExperiment;
        if (this._e1Drag) { this._applyE1(p); return true; }
        if (this._e3Drag) {
          const st = this._stage;
          s.e3LightX = this.clamp((p.x - st.x) / st.w, 0.05, 0.95);
          s.e3LightY = this.clamp((p.y - st.y) / st.h, 0.06, 0.8);
          s.e3LightOn = true;
          return true;
        }
        if (this._e5Pointer) {
          if (Math.hypot(p.x - this._e5Start.x, p.y - this._e5Start.y) > 55) {
            this._e5Pointer = false;
            this.setHold(false);
          }
          return true;
        }
        if (this._e6Drag) { this._applyE6(p); return true; }
        if (this._e7Drag) { this._applyE7(p); return true; }
        return false;
      }

      handlePointerUp(pt, e) {
        this._pointer.down = false;
        this._e1Drag = false;
        this._e3Drag = false;
        this._e6Drag = false;
        this._e7Drag = false;
        if (this._e5Pointer) {
          this._e5Pointer = false;
          this.setHold(false);
        }
        return true;
      }

      _applyE1(p) {
        const st = this._stage;
        const t = this.clamp((p.x - (st.x + st.w * 0.08)) / (st.w * 0.5), 0, 1);
        this.sim.e1Dist = 50 - t * 30;
        this.syncControl('dist', this.sim.e1Dist);
      }

      _applyE6(p) {
        const c = this._e6Center;
        if (!c) return;
        const px = Math.abs(p.x - c.x);
        const gap = 1.5 + this.clamp((px - 20) / 60, 0, 1) * 0.5;
        this.sim.e6Gap = Math.round(gap * 20) / 20;
        this.syncControl('gap6', this.sim.e6Gap);
      }

      _applyE7(p) {
        const g = this._e7Geo;
        if (!g) return;
        const a = Math.atan2(g.cy - p.y, p.x - g.cx) * 180 / Math.PI;
        this.sim.e7Angle = this.clamp(a, 0, 90);
        this.syncControl('angle7', this.sim.e7Angle);
      }

      renderPip() {}

      getTheoryContent() {
        return [
          '<p><strong>Модуль 6 — практикум: девять классических опытов физиологии зрения.</strong> Каждый опыт полностью интерактивен и одновременно показывает схему глаза или зрительного пути, которая реагирует на ваши действия.</p>',
          '<ul>',
          '<li><strong>Слепое пятно Мариотта.</strong> Луч от кружка попадает на диск зрительного нерва, где нет фоторецепторов; сигнал обнуляется, а кора заполняет провал белым полем.</li>',
          '<li><strong>«Дыра в ладони».</strong> Бинокулярная фузия двух оптических каналов: вдаль оси параллельны, хрусталики плоские, в перекрытии открывается окно фузии.</li>',
          '<li><strong>Рефлекс Пуркине.</strong> ipRGC → претектум → оба ядра Эдингера–Вестфаля → CN III; освещение одного глаза сужает оба зрачка с 7.0 до 2.5 мм.</li>',
          '<li><strong>Последовательный цветовой образ.</strong> Истощение L/M/S-пигмента и комплементарный фантом на белом фоне; RPE постепенно ресинтизирует пигмент.</li>',
          '<li><strong>Эффект Трокслера.</strong> Периферическая адаптация при строгой фиксации; микросаккада возвращает пятна.</li>',
          '<li><strong>Иллюзия сосиски.</strong> Диспаратность сетчаток при фокусе вдаль создаёт фантомный цилиндр между двумя стержнями.</li>',
          '<li><strong>Периферическое цветовое зрение.</strong> Палочки на периферии и колбочки в макуле дают последовательность «яркость → контур → цвет»; синий и жёлтый распознаются раньше.</li>',
          '<li><strong>Тауматроп.</strong> Персистенция фоторецепторов 50–100 мс; выше 12–15 об/с птица и клетка сливаются.</li>',
          '<li><strong>Сетка Амслера и fovea.</strong> В ямке слои 10→3 раздвинуты, свет напрямую достигает колбочек слоя 2; связь 1:1:1 обеспечивает максимальную остроту.</li>',
          '</ul>',
          '<p><strong>Как работать:</strong> выберите опыт в списке слева, используйте ползунки и кнопки в правой панели, а также перетаскивайте объекты прямо на сцене (карточку, фонарик, маркер, стержни). Кнопка «Запустить» внизу запускает автоматический сценарий выбранного опыта.</p>'
        ].join('');
      }
    }

    // --- 7. МОДУЛЬ 7: ГЛАЗНОЕ ДНО (ФУНДУС) ---


    // ======================================================================
    // M7: КЛИНИЧЕСКИЕ СЦЕНАРИИ ГЛАЗНОГО ДНА
    // ======================================================================
    const FUNDUS_M7_DATA = {
      hypertension: {
        short: 'Гипертония',
        name: 'Гипертоническая ретинопатия',
        color: '#f59e0b',
        phases: [
          [0, 5, 'Вазоконстрикция'],
          [5, 12, 'Артериолосклероз'],
          [12, 20, 'Злокачественная фаза']
        ],
        markers: [
          {
            n: 1, title: 'АВ-перекрёсты (Салюс–Гунн)', zone: 'верхне-височная аркада',
            x: -22, y: -151, show: 7, full: 16, speed: 'хронически · 7–16 с', phase: 'артериолосклероз',
            normal: 'Артериола и венула идут в общей адвентициальной оболочке. В норме артериола пересекает венулу без сдавления: просвет вены ровный, кровоток ламинарный.',
            patho: 'Склерозированная плотная артериола сдавливает податливую венулу. Вена делает S-образный изгиб, сужается в точке перекрёста и расширяется дистальнее — феномен Салюса–Гунна. Возникает локальный венозный застой.',
            dyn: 'Развивается годами по мере гиалиноза стенки. В модели маркер проявляется с 7–8 с и достигает максимума к 16–20 с.'
          },
          {
            n: 2, title: 'Парамакулярные венулы (Гвист)', zone: 'парафовеолярная зона',
            x: 88, y: 92, show: 9, full: 17, speed: 'постепенно · 9–17 с', phase: 'венозный застой',
            normal: 'Вокруг аваскулярной зоны макулы тонкие венулы образуют правильную радиальную сеть. Их стенка эластична, диаметр равномерный.',
            patho: 'Капиллярная гипертензия и нарушение оттока перерастягивают мелкие венулы. Появляется штопорообразная извитость — симптом Гвиста; стенка пропитывается плазмой, возможны микроотёки.',
            dyn: 'Нарастает при стойкой неконтролируемой гипертензии. В модели — с 9 с, максимум к 17 с.'
          },
          {
            n: 3, title: 'Слой нервных волокон (RNFL)', zone: 'перипапиллярно, верхний сектор',
            x: -2, y: -224, show: 13, full: 19, speed: 'остро/подостро · 13–19 с', phase: 'ишемия',
            normal: 'Перипапиллярный RNFL собирает аксоны ганглиозных клеток в пучки, идущие радиально к диску. Волокна образуют характерные светлые полосы на красном фоне.',
            patho: 'Острая ишемия прекапиллярных артериол и отёк аксонов дают ватообразные (мягкие) экссудаты. Разрыв мелких сосудов приводит к штрихообразным кровоизлияниям по ходу волокон.',
            dyn: 'Остро при гипертоническом кризе. В модели — с 13 с, максимум к 19 с.'
          },
          {
            n: 4, title: 'Диск зрительного нерва', zone: 'перипапиллярный край',
            x: -148, y: -18, show: 14, full: 20, speed: 'быстро · 14–20 с', phase: 'папиллоэдема',
            normal: 'ДЗН — место выхода аксонов. Границы чёткие, нейроретинальный поясок розовый, экскавация около 0,3. Вены умеренного калибра.',
            patho: 'Срыв ауторегуляции и резкий подъём давления вызывают внеклеточный отёк диска. Границы размываются, аксоны набухают, вены расширяются — папиллоэдема злокачественной гипертензии.',
            dyn: 'Быстро, в течение часов–дней при кризе. В модели — с 14 с, максимум к 20 с.'
          }
        ]
      },
      diabetes: {
        short: 'Диабет',
        name: 'Диабетическая ретинопатия',
        color: '#22c55e',
        phases: [
          [0, 6, 'Микроаневризмы'],
          [6, 13, 'Макулярный отёк'],
          [13, 17.5, 'Препролиферация'],
          [17.5, 20, 'Пролиферация']
        ],
        markers: [
          {
            n: 1, title: 'Капиллярное русло', zone: 'задний полюс',
            x: 62, y: 142, show: 2.5, full: 7, speed: 'медленно · 2–7 с', phase: 'микроаневризмы',
            normal: 'Капилляры заднего полюса имеют плотные контакты эндотелия и перициты, поддерживающие стенку. Гематоретинальный барьер непроницаем для крупных молекул.',
            patho: 'Гликирование базальной мембраны и гибель перицитов истончают стенку. Образуются микроаневризмы и точечные/пятнистые кровоизлияния в средних слоях сетчатки.',
            dyn: 'Медленно, ранний доклинический признак. В модели — с 2,5 с, максимум к 7 с.'
          },
          {
            n: 2, title: 'Макула', zone: 'фовеолярная зона',
            x: 126, y: 60, show: 7, full: 13, speed: 'постепенно · 7–13 с', phase: 'макулярный отёк',
            normal: 'Макула — зона максимальной плотности колбочек. Внутренний гематоретинальный барьер удерживает плазму и липиды внутри капилляров; фовеола аваскулярна.',
            patho: 'Поломка внутреннего ГРБ ведёт к просачиванию плазмы — диабетический макулярный отёк. Липиды и белки откладываются по краям в виде твёрдых экссудатов, формируя кольцо circinata.',
            dyn: 'Постепенно, месяцы. В модели — с 7 с, максимум к 13 с.'
          },
          {
            n: 3, title: 'Средняя периферия', zone: 'зона неперфузии',
            x: -28, y: 220, show: 13, full: 17.5, speed: 'препролиферативная · 13–17,5 с', phase: 'ишемия',
            normal: 'Средняя периферия снабжается капиллярами. Вены равномерного калибра, без чёткообразных расширений и шунтов.',
            patho: 'Закупорка капилляров создаёт зоны неперфузии и ишемии. Вены приобретают чёткообразность, появляются интраретинальные микрососудистые аномалии (ИРМА) — шунты между артериолами и венулами.',
            dyn: 'Препролиферативная стадия, месяцы–годы. В модели — с 13 с, максимум к 17,5 с.'
          },
          {
            n: 4, title: 'Неоваскуляризация', zone: 'ДЗН и аркады',
            x: -86, y: -92, show: 17, full: 20, speed: 'быстро · 17–20 с', phase: 'пролиферация',
            normal: 'На поверхности ДЗН и вдоль аркад сосудов нет. Задняя гиалоидная мембрана прозрачна и не содержит новообразованных петель.',
            patho: 'Гипоксия запускает выброс VEGF. Хрупкие новообразованные сосуды растут по гиалоидной мембране, кровоточат в стекловидное тело и тянут сетчатку, формируя тракционные разрывы.',
            dyn: 'Быстро на фоне тяжёлой ишемии. В модели — с 17 с, максимум к 20 с.'
          }
        ]
      },
      glaucoma: {
        short: 'Глаукома',
        name: 'Глаукомная оптическая нейропатия',
        color: '#10b981',
        phases: [
          [0, 6, 'Начальная'],
          [6, 14, 'Развитая'],
          [14, 20, 'Далекозашедшая']
        ],
        markers: [
          {
            n: 1, title: 'Нейроретинальный поясок', zone: 'верхне-височный сектор',
            x: -80, y: -48, show: 2, full: 18, speed: 'хронически · 2–18 с', phase: 'истончение пояска',
            normal: 'Нейроретинальный поясок — слой аксонов и глии между краем диска и экскавацией. В норме он розовый, ширина секторов неравномерна, но нижний и верхний сохранены.',
            patho: 'Повышенное ВГД и ишемия деформируют решётчатую пластинку. Аксоны сдавливаются, транспорт BDNF нарушается, поясок истончается в нижне- и верхне-височных секторах — сначала локальные выемки, затем диффузная атрофия.',
            dyn: 'Хронически, неуклонно, годами. В модели — с 2 с, максимум к 18 с.'
          },
          {
            n: 2, title: 'Экскавация ДЗН', zone: 'центральная чаша',
            x: -88, y: -2, show: 0.5, full: 20, speed: 'медленно · 0,5–20 с', phase: 'глаукомная чаша',
            normal: 'Физиологическая экскавация — центральное углубление диска. Соотношение Э/Д 0,2–0,4; сосудистый пучок проходит по центру, поры решётчатой пластинки не видны.',
            patho: 'Чаша прогрессирующе расширяется и углубляется, Э/Д превышает 0,5–0,6. Сосудистый пучок смещается назально, обнажаются серые поры решётчатой пластинки, края чаши становятся крутыми.',
            dyn: 'Медленно, пропорционально гибели аксонов. В модели — с 0,5 с, максимум к 20 с.'
          },
          {
            n: 3, title: 'Дефекты RNFL и кровоизлияние Дранса', zone: 'перипапиллярно',
            x: -158, y: 2, show: 12, full: 16, speed: 'остро + хронически · 12–16 с', phase: 'активная прогрессия',
            normal: 'Перипапиллярный RNFL — пучки аксонов, идущие к диску. На красном фоне видны радиальные светлые полосы без клиновидных выпадений.',
            patho: 'Клиновидные тёмные дефекты соответствуют выпавшим пучкам. При активном прогрессировании на краю диска возникает линейное пламевидное кровоизлияние Дранса — признак нестабильной перфузии.',
            dyn: 'Дефекты хронические, геморрагия острая. В модели — с 12 с, максимум к 16 с.'
          },
          {
            n: 4, title: 'Перипапиллярная атрофия', zone: 'бета-зона вокруг диска',
            x: -158, y: 58, show: 5, full: 20, speed: 'хронически · 5–20 с', phase: 'бета-зона',
            normal: 'Перипапиллярная хориоретинальная зона прилежит к диску. РПЭ и хориокапилляры обеспечивают питание наружных слоёв, граница диска и сетчатки ровная.',
            patho: 'Локальная ишемия вызывает атрофию РПЭ и хориоидеи вокруг диска. Формируется бета-зона перипапиллярной атрофии: бледное кольцо с просвечивающими крупными хориоидальными сосудами.',
            dyn: 'Хронически, параллельно прогрессии глаукомы. В модели — с 5 с, максимум к 20 с.'
          }
        ]
      },
      amd: {
        short: 'ВМД',
        name: 'Возрастная макулярная дегенерация',
        color: '#eab308',
        subtypes: {
          dry: {
            label: 'Сухая',
            name: 'Сухая (атрофическая) ВМД',
            phases: [
              [0, 6, 'Мягкие друзы'],
              [6, 13, 'Атрофия РПЭ'],
              [13, 20, 'Географическая атрофия']
            ],
            markers: [
              {
                n: 1, title: 'Макула и фовеола', zone: 'центральное зрение',
                x: 156, y: 54, show: 2, full: 6, speed: 'прицельно · 2–6 с', phase: 'поражение центра',
                normal: 'Фовеола — центральная ямка макулы с максимальной плотностью колбочек и аваскулярной зоной. Она отвечает за центральное зрение высокой остроты.',
                patho: 'При ВМД страдает именно центр при сохранной периферии. Друзы и атрофия разрушают фоторецепторы и РПЭ, центральное зрение падает, появляется метаморфопсия и скотома.',
                dyn: 'Прицельное поражение макулы. В модели маркер появляется с 2 с, затем прогрессирует до 20 с.'
              },
              {
                n: 2, title: 'РПЭ и мембрана Бруха', zone: 'друзы и атрофия',
                x: 58, y: 78, show: 3, full: 20, speed: 'медленно, годы · 3–20 с', phase: 'друзы → атрофия',
                normal: 'РПЭ фагоцитирует наружные сегменты фоторецепторов. Мембрана Бруха обеспечивает диффузию кислорода из хориокапилляров; друзы отсутствуют.',
                patho: 'Фагоцитоз замедляется, мембрана Бруха утолщается и кальцифицируется. Накапливаются мягкие сливные друзы, появляется гипер- и гипопигментация. Затем РПЭ и хориокапилляры атрофируются — географическая атрофия с просвечиванием крупных хориоидальных сосудов.',
                dyn: 'Медленно, годами. В модели — с 3 с, максимум к 20 с.'
              }
            ]
          },
          wet: {
            label: 'Влажная',
            name: 'Влажная (экссудативная) ВМД',
            phases: [
              [0, 5, 'Друзы и микротрещины'],
              [5, 12, 'Хориоидальная неоваскуляризация'],
              [12, 20, 'Геморрагии и фиброз']
            ],
            markers: [
              {
                n: 1, title: 'Макула и фовеола', zone: 'центральное зрение',
                x: 100, y: 35, show: 2, full: 6, speed: 'быстро · 2–6 с', phase: 'поражение центра',
                normal: 'Фовеола — аваскулярная центральная ямка с максимальной плотностью колбочек. Она обеспечивает центральное зрение и цветовосприятие.',
                patho: 'При влажной ВМД под макулой растёт ХНВ. Жидкость и кровь отслаивают нейроэпителий, формируется центральная скотома и резкое падение зрения; периферия долго остаётся интактной.',
                dyn: 'Стремительно, дни–недели. В модели — с 2 с, максимум к 6 с.'
              },
              {
                n: 2, title: 'РПЭ и друзы', zone: 'мембрана Бруха',
                x: 132, y: 124, show: 2, full: 8, speed: 'предвестник · 2–8 с', phase: 'друзы',
                normal: 'РПЭ и мембрана Бруха разделяют хориокапилляры и субретинальное пространство. Барьер непроницаем для сосудов.',
                patho: 'Мягкие друзы и возрастные изменения Бруха создают микротрещины. Через них хориоидальные сосуды прорастают под РПЭ — формируется ХНВ.',
                dyn: 'Друзы предшествуют ХНВ. В модели видны с 2 с, затем частично перекрываются экссудацией к 8 с.'
              },
              {
                n: 3, title: 'Субретинальное пространство и хориоидея', zone: 'ХНВ / геморрагическая отслойка',
                x: 64, y: 84, show: 5, full: 14, speed: 'остро · 5–14 с', phase: 'ХНВ',
                normal: 'Субретинальное пространство и хориокапилляры разделены мембраной Бруха и РПЭ. В норме сосуды хориоидеи не проникают под РПЭ.',
                patho: 'Гипоксия и VEGF запускают хориоидальную неоваскуляризацию. Серозная и геморрагическая отслойка РПЭ и нейроэпителия, кровоизлияния, затем фиброзный дисковидный рубец.',
                dyn: 'Стремительно, дни–недели. В модели — с 5 с, максимум к 14 с; фиброз нарастает к 20 с.'
              }
            ]
          }
        }
      },
      occlusion: {
        short: 'Окклюзия',
        name: 'Окклюзия сосудов сетчатки',
        color: '#38bdf8',
        subtypes: {
          crvo: {
            label: 'ЦВС',
            name: 'Окклюзия центральной вены сетчатки (ЦВС)',
            phases: [
              [0, 3, 'Тромбоз'],
              [3, 8, 'Венозный застой'],
              [8, 20, 'Отёк и ишемия']
            ],
            markers: [
              {
                n: 1, title: 'Венозное дерево', zone: 'все четыре квадранта',
                x: -36, y: -54, show: 2, full: 6, speed: 'остро, часы · 2–6 с', phase: 'венозный блок',
                normal: 'Центральная вена собирает кровь из четырёх квадрантов. Просвет ровный, кровоток ламинарный, стенки не расширены.',
                patho: 'Тромбоз у решётчатой пластинки блокирует отток. Вены резко расширяются и становятся извитыми, капилляры разрываются — множественные пламевидные кровоизлияния во всех квадрантах, картина «раздавленного помидора».',
                dyn: 'Острейшее событие, часы. В модели — с 2 с, максимум к 6 с.'
              },
              {
                n: 2, title: 'Макула', zone: 'макулярный отёк',
                x: 128, y: 60, show: 3, full: 8, speed: 'остро/подостро · 3–8 с', phase: 'отёк',
                normal: 'Макула дренируется ветвями ЦВС. В норме она без отёка, фовеолярный рефлекс сохранён.',
                patho: 'Венозный застой повышает гидростатическое давление, жидкость просачивается в сетчатку. Развивается макулярный отёк, возможен кистозный компонент и резкое снижение зрения.',
                dyn: 'Остро/подостро. В модели — с 3 с, максимум к 8 с.'
              },
              {
                n: 3, title: 'Диск зрительного нерва', zone: 'отёк диска',
                x: -148, y: -18, show: 4, full: 9, speed: 'остро · 4–9 с', phase: 'папиллоэдема',
                normal: 'ДЗН розовый, границы чёткие. Вены умеренного калибра, спонтанный венозный пульс сохранён.',
                patho: 'Венозный застой и ишемия вызывают отёк диска. Границы размываются, вены полнокровны, диск проминирует; возможен венозный пульс, который исчезает.',
                dyn: 'Остро, параллельно венозному блоку. В модели — с 4 с, максимум к 9 с.'
              }
            ]
          },
          crao: {
            label: 'ЦАС',
            name: 'Окклюзия центральной артерии сетчатки (ЦАС)',
            phases: [
              [0, 2, 'Эмболия'],
              [2, 5, 'Ишемический отёк'],
              [5, 20, 'Острая ишемия']
            ],
            markers: [
              {
                n: 1, title: 'Внутренние слои сетчатки', zone: 'молочно-белый отёк',
                x: 4, y: 172, show: 1.2, full: 4, speed: 'острейше · 90–100 мин', phase: 'ишемия',
                normal: 'Внутренние слои сетчатки снабжает центральная артерия. Артериолы узкие, но кровоток непрерывный; фовеола питается из хориокапилляров.',
                patho: 'Эмбол или тромб останавливает приток. Внутриклеточный отёк ганглиозных клеток и RNFL даёт молочно-белое помутнение. Артериолы сужены, кровоток фрагментирован — «бокс-кары».',
                dyn: 'Острейшая катастрофа: необратимость через 90–100 минут. В модели — с 1,2 с, максимум к 4 с.'
              },
              {
                n: 2, title: 'Фовеола', zone: 'симптом «вишнёвой косточки»',
                x: 132, y: 62, show: 2, full: 5, speed: 'первые часы · 2–5 с', phase: 'вишнёвая косточка',
                normal: 'В фовеоле нет внутренних слоёв и артериол: фоторецепторы питаются напрямую из хориокапилляров. Поэтому она выглядит темнее окружающей сетчатки.',
                patho: 'На фоне белой отёчной сетчатки хориоидальное кровоснабжение сохраняет красный цвет фовеолы. Возникает классический симптом «вишнёвой косточки» — контраст между ишемизированной сетчаткой и сохранной хориоидеей.',
                dyn: 'Появляется одновременно с отёком, в первые часы. В модели — с 2 с, максимум к 5 с.'
              }
            ]
          }
        }
      }
    };

    const FUNDUS_M7_ORDER = ['hypertension', 'diabetes', 'glaucoma', 'amd', 'occlusion'];

    class FundusModule extends BaseVisualModule {
      constructor(state) {
        super(state);
        this.time = 0;
        this.t = 0;
        this.playing = false;
        this.disease = 'hypertension';
        this.subtype = null;
        this.selected = null;
        this.hovered = null;
        this.showTable = false;
        this._active = false;
        this._uiT = -1;
        this.R = 300;
        this.D = { x: -105, y: -18 };
        this.M = { x: 100, y: 35 };
        this._buildScene();
        this._bindUI();
      }

      _rng(seed) {
        let s = seed >>> 0;
        return () => {
          s = (s + 0x6D2B79F5) >>> 0;
          let t = Math.imul(s ^ (s >>> 15), 1 | s);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
      }

      _clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
      _smooth(a, b, x) {
        const q = this._clamp((x - a) / Math.max(0.0001, b - a), 0, 1);
        return q * q * (3 - 2 * q);
      }

      getBaseDef() { return FUNDUS_M7_DATA[this.disease]; }
      getSubDef() {
        const base = this.getBaseDef();
        if (!base || !base.subtypes) return null;
        return base.subtypes[this.subtype] || null;
      }
      getDef() {
        const base = this.getBaseDef();
        if (!base) return null;
        const sub = this.getSubDef();
        return sub ? Object.assign({}, base, sub) : base;
      }
      getMarkers() {
        const def = this.getDef();
        return (def && def.markers) ? def.markers : [];
      }
      getColor() {
        const base = this.getBaseDef();
        return (base && base.color) || '#f59e0b';
      }

      _buildScene() {
        const R = this.R;
        const rng = this._rng(0x51F0D5);
        this.vessels = [];
        this.crossings = [];

        const add = (pts, w, kind, main) => {
          this.vessels.push({ pts, w, kind, main: !!main });
        };
        const D = this.D;

        // Крупные аркады: верхняя/нижняя височные и назальные
        add([
          { x: D.x - 2, y: D.y - 12 }, { x: -104, y: -78 }, { x: -58, y: -143 },
          { x: 8, y: -174 }, { x: 88, y: -174 }, { x: 158, y: -142 },
          { x: 220, y: -112 }, { x: 270, y: -78 }
        ], 10.2, 'vein', true);
        add([
          { x: D.x + 4, y: D.y + 6 }, { x: -94, y: 62 }, { x: -46, y: 128 },
          { x: 18, y: 158 }, { x: 96, y: 162 }, { x: 168, y: 132 },
          { x: 222, y: 112 }, { x: 270, y: 92 }
        ], 10.5, 'vein', true);
        add([
          { x: D.x - 8, y: D.y - 2 }, { x: -140, y: -68 }, { x: -192, y: -108 },
          { x: -240, y: -148 }
        ], 8.2, 'vein', true);
        add([
          { x: D.x - 8, y: D.y + 6 }, { x: -142, y: 48 }, { x: -198, y: 82 },
          { x: -246, y: 112 }
        ], 7.8, 'vein', true);

        // Парные артерии рядом с венами
        add([
          { x: D.x + 8, y: D.y - 22 }, { x: -84, y: -92 }, { x: -30, y: -158 },
          { x: 42, y: -188 }, { x: 122, y: -186 }, { x: 198, y: -154 },
          { x: 248, y: -116 }, { x: 276, y: -86 }
        ], 6.8, 'artery', true);
        add([
          { x: D.x + 12, y: D.y + 14 }, { x: -80, y: 76 }, { x: -26, y: 142 },
          { x: 42, y: 176 }, { x: 122, y: 174 }, { x: 196, y: 146 },
          { x: 248, y: 112 }, { x: 276, y: 86 }
        ], 6.5, 'artery', true);
        add([
          { x: D.x - 14, y: D.y - 12 }, { x: -154, y: -82 }, { x: -210, y: -126 },
          { x: -252, y: -168 }
        ], 5.4, 'artery', true);
        add([
          { x: D.x - 14, y: D.y + 14 }, { x: -154, y: 62 }, { x: -214, y: 98 },
          { x: -254, y: 132 }
        ], 5.2, 'artery', true);

        // Ветвление крупных стволов: рекурсивное дерево, направленное к периферии
        const growTree = (x, y, ang, len, w, depth, kind) => {
          if (depth < 0 || w < 0.7) return;
          const ex = x + Math.cos(ang) * len;
          const ey = y + Math.sin(ang) * len;
          if (Math.hypot(ex, ey) > R - 8) return;
          // Аваскулярная зона макулы
          const dx = ex - x, dy = ey - y;
          const l2 = dx * dx + dy * dy || 1;
          const q = Math.max(0, Math.min(1, ((this.M.x - x) * dx + (this.M.y - y) * dy) / l2));
          const px = x + dx * q, py = y + dy * q;
          if (Math.hypot(px - this.M.x, py - this.M.y) < 54) return;
          const bend = (rng() - 0.5) * len * 0.45;
          const mx = x + Math.cos(ang) * len * 0.5 - Math.sin(ang) * bend;
          const my = y + Math.sin(ang) * len * 0.5 + Math.cos(ang) * bend;
          add([{ x, y }, { x: mx, y: my }, { x: ex, y: ey }], w, kind, false);
          if (depth <= 0) return;
          const spread = 0.28 + rng() * 0.22;
          growTree(ex, ey, ang - spread, len * (0.58 + rng() * 0.12), w * 0.62, depth - 1, kind);
          growTree(ex, ey, ang + spread, len * (0.58 + rng() * 0.12), w * 0.62, depth - 1, kind);
        };
        this.vessels.forEach(v => {
          if (!v.main) return;
          for (let i = 1; i < v.pts.length - 1; i++) {
            if (rng() < 0.24) continue;
            const p = v.pts[i];
            const baseAng = Math.atan2(p.y, p.x) + (rng() - 0.5) * 0.55;
            growTree(p.x, p.y, baseAng, 42 + rng() * 42, Math.max(2.0, v.w * 0.46), 3, v.kind);
            if (rng() > 0.55) {
              growTree(p.x, p.y, baseAng + (rng() - 0.5) * 0.9, 30 + rng() * 34, Math.max(1.5, v.w * 0.32), 2, v.kind);
            }
          }
        });
        // Перифовеолярные ветви: подходят к аваскулярной зоне, но не входят в неё
        for (let i = 0; i < 20; i++) {
          const upper = i % 2 === 0;
          const src = upper ? this.vessels[0].pts : this.vessels[1].pts;
          const p = src[2 + Math.floor(rng() * (src.length - 3))];
          const ang = Math.atan2(this.M.y - p.y, this.M.x - p.x) + (rng() - 0.5) * 0.7;
          growTree(p.x, p.y, ang, 38 + rng() * 34, 2.4 + rng() * 1.5, 1, upper ? 'vein' : 'artery');
        }

        // Радиальные короткие веточки у диска
        for (let i = 0; i < 18; i++) {
          const a = rng() * Math.PI * 2;
          const r = 46 + rng() * 22;
          growTree(this.D.x + Math.cos(a) * r, this.D.y + Math.sin(a) * r, a + (rng() - 0.5) * 0.7, 18 + rng() * 26, 1.4 + rng() * 1.4, 1, i % 2 ? 'artery' : 'vein');
        }

        // Хориоидальные «полосы» и зернистость
        this.choriocap = [];
        for (let i = 0; i < 32; i++) {
          this.choriocap.push({
            a0: rng() * Math.PI * 2,
            r0: 100 + rng() * 180,
            len: 0.3 + rng() * 0.9,
            w: 0.8 + rng() * 3.2,
            a: 0.025 + rng() * 0.05
          });
        }
        this.speckles = [];
        for (let i = 0; i < 720; i++) {
          const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * (R - 5);
          this.speckles.push({
            x: Math.cos(a) * rr, y: Math.sin(a) * rr,
            r: 0.55 + rng() * 2.1, a: 0.025 + rng() * 0.075
          });
        }
        this.patches = [];
        for (let i = 0; i < 34; i++) {
          const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * (R - 30);
          this.patches.push({
            x: Math.cos(a) * rr, y: Math.sin(a) * rr,
            rx: 18 + rng() * 44, ry: 10 + rng() * 30,
            rot: rng() * Math.PI, a: 0.025 + rng() * 0.045
          });
        }

        // Крупные хориоидальные сосуды (глубокий слой)
        this.choroidVessels = [];
        for (let i = 0; i < 24; i++) {
          const a0 = rng() * Math.PI * 2;
          const rr = 90 + rng() * 160;
          this.choroidVessels.push({
            a0, r0: rr, len: 0.25 + rng() * 0.8, w: 3 + rng() * 9,
            a: 0.035 + rng() * 0.045, bend: (rng() - 0.5) * 26
          });
        }

        // Радиальные пучки RNFL
        this.rnfl = [];
        for (let i = 0; i < 128; i++) {
          const a = (i / 128) * Math.PI * 2 + (rng() - 0.5) * 0.03;
          const r0 = 40 + rng() * 12;
          const len = 80 + rng() * 175;
          this.rnfl.push({
            a, r0, len,
            w: 0.4 + rng() * 0.9,
            a2: 0.016 + rng() * 0.038
          });
        }

        // Точки АВ-перекрёстов (совпадают со стволами)
        this.crossings = [
          { x: -24, y: -148, angle: -0.55, sev: 1 },
          { x: 42, y: 160, angle: 0.2, sev: 0.9 },
          { x: 148, y: -126, angle: -0.1, sev: 0.8 }
        ];

        // Детерминированные «очаги» для сцен
        this.lesionSeed = 0x2C0FFEE;
      }

      // ------------------------------------------------------------------
      // UI / PLAYER
      // ------------------------------------------------------------------
      _bindUI() {
        this.elPlayer = document.getElementById('fundus-player');
        this.elPop = document.getElementById('fundus-popover');
        this.elTable = document.getElementById('fundus-table-modal');
        this.elBackdrop = document.getElementById('fundus-table-backdrop');
        this.elTimeline = document.getElementById('fundus-timeline');
        this.elPlay = document.getElementById('btn-fundus-play');
        this.elPlayIco = document.getElementById('fundus-play-ico');
        this.elPlayLabel = document.getElementById('fundus-play-label');
        this.elTime = document.getElementById('fundus-time');
        this.elDiseaseName = document.getElementById('fundus-disease-name');
        this.elPhaseName = document.getElementById('fundus-phase-name');
        this.elMarkerHint = document.getElementById('fundus-marker-hint');
        this.elSubtypes = document.getElementById('fundus-subtypes');

        document.querySelectorAll('[data-fd]').forEach(btn => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-fd');
            if (!FUNDUS_M7_DATA[id]) return;
            this.disease = id;
            const base = FUNDUS_M7_DATA[id];
            this.subtype = base.subtypes ? Object.keys(base.subtypes)[0] : null;
            this._resetToNormal();
            this._updateUI();
          });
        });
        document.querySelectorAll('[data-fsub]').forEach(btn => {
          btn.addEventListener('click', () => {
            const group = btn.getAttribute('data-subgroup');
            if (group !== this.disease) return;
            const sub = btn.getAttribute('data-fsub');
            if (this.subtype === sub) return;
            this.subtype = sub;
            this._resetToNormal();
            this._updateUI();
          });
        });

        if (this.elPlay) this.elPlay.addEventListener('click', () => {
          if (this.t >= 20 - 0.001) this.t = 0;
          this.playing = !this.playing;
          this._updateUI();
        });
        const resetBtn = document.getElementById('btn-fundus-reset');
        if (resetBtn) resetBtn.addEventListener('click', () => this._resetToNormal());
        if (this.elTimeline) {
          this.elTimeline.addEventListener('input', () => {
            this.t = this._clamp(parseFloat(this.elTimeline.value) || 0, 0, 20);
            this.playing = false;
            this._updateUI();
          });
        }
        const tableBtn = document.getElementById('btn-fundus-table');
        if (tableBtn) tableBtn.addEventListener('click', () => this._openTable());
        const tableClose = document.getElementById('btn-fundus-table-close');
        if (tableClose) tableClose.addEventListener('click', () => this._closeTable());
        if (this.elBackdrop) this.elBackdrop.addEventListener('click', () => this._closeTable());
        document.querySelectorAll('#fundus-table-modal tr[data-row]').forEach(row => {
          row.addEventListener('click', () => {
            const id = row.getAttribute('data-row');
            if (!FUNDUS_M7_DATA[id]) return;
            this.disease = id;
            const base = FUNDUS_M7_DATA[id];
            this.subtype = base.subtypes ? Object.keys(base.subtypes)[0] : null;
            this._closeTable();
            this._resetToNormal();
            this._updateUI();
          });
        });
        const popClose = document.getElementById('btn-fundus-pop-close');
        if (popClose) popClose.addEventListener('click', () => this._closePopover());
        const cont = document.getElementById('btn-fundus-continue');
        if (cont) cont.addEventListener('click', () => {
          this._closePopover();
          this.playing = true;
          if (this.t >= 20 - 0.001) this.t = 0;
          this._updateUI();
        });

        window.addEventListener('resize', () => {
          if (this._active) {
            this._fitCamera();
            this._positionPopover();
          }
        });
      }

      _resetToNormal() {
        this.t = 0;
        this.playing = false;
        this.selected = null;
        this.hovered = null;
        this._closePopover();
        this._updateUI();
      }

      _openTable() {
        this.playing = false;
        this._closePopover();
        if (this.elTable) this.elTable.classList.remove('hidden');
        if (this.elBackdrop) this.elBackdrop.classList.remove('hidden');
        this.showTable = true;
        if (typeof app !== 'undefined' && app && app.pauseScene) app.pauseScene();
        this._updateUI();
      }
      _closeTable() {
        if (this.elTable) this.elTable.classList.add('hidden');
        if (this.elBackdrop) this.elBackdrop.classList.add('hidden');
        this.showTable = false;
        if (typeof app !== 'undefined' && app && app.syncScenePause) app.syncScenePause();
      }

      _openPopover(m) {
        if (!m) return;
        this.selected = m.n;
        this.playing = false;
        document.body.classList.add('fundus-pop-open');
        const set = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
        set('fp-num', m.n);
        set('fp-title', m.title);
        set('fp-zone', m.zone);
        set('fp-normal', m.normal);
        set('fp-patho', m.patho);
        set('fp-dyn', m.dyn);
        set('fp-speed', m.speed);
        set('fp-stage', 't = ' + this.t.toFixed(1) + ' с · ' + this._phaseName());
        if (this.elPop) this.elPop.classList.remove('hidden');
        this._positionPopover();
        this._updateUI();
      }
      _closePopover() {
        if (this.elPop) this.elPop.classList.add('hidden');
        document.body.classList.remove('fundus-pop-open');
        this.selected = null;
      }

      _positionPopover() {
        if (!this.elPop || this.elPop.classList.contains('hidden')) return;
        const m = this.getMarkers().find(x => x.n === this.selected);
        if (!m) return;
        if (window.innerWidth <= 768) {
          this.elPop.style.left = '';
          this.elPop.style.top = '';
          this.elPop.style.right = '';
          this.elPop.style.bottom = '';
          return;
        }
        const cam = (typeof app !== 'undefined' && app.camera) ? app.camera : null;
        if (!cam) return;
        const zoom = cam.zoom || 1;
        const sx = window.innerWidth / 2 + (cam.pan ? cam.pan.x : 0) + m.x * zoom;
        const sy = window.innerHeight / 2 + (cam.pan ? cam.pan.y : 0) + m.y * zoom;
        const rect = this.elPop.getBoundingClientRect();
        const w = rect.width || 346;
        const h = Math.min(rect.height || 420, window.innerHeight - 90);
        let left = sx + 28;
        if (left + w > window.innerWidth - 14) left = sx - w - 28;
        left = this._clamp(left, 14, window.innerWidth - w - 14);
        let top = sy - h * 0.45;
        const hdr = document.querySelector('.top-header');
        const minTop = Math.ceil(hdr ? hdr.getBoundingClientRect().bottom : 78) + 10;
        top = this._clamp(top, minTop, Math.max(minTop, window.innerHeight - h - 14));
        this.elPop.style.left = left + 'px';
        this.elPop.style.top = top + 'px';
        this.elPop.style.right = 'auto';
        this.elPop.style.bottom = 'auto';
      }

      _phaseName() {
        const def = this.getDef();
        if (!def) return 'Норма';
        const t = this.t;
        if (t < 0.25) return 'Норма';
        let cur = def.phases[0][2];
        for (const p of def.phases) {
          if (t >= p[0] - 0.001 && t <= p[1] + 0.001) { cur = p[2]; break; }
          if (t > p[1]) cur = p[2];
        }
        return cur;
      }

      _updateUI() {
        if (!this._active) return;
        const def = this.getDef();
        if (!def) return;
        const pct = (this.t / 20) * 100;
        if (this.elTimeline) {
          this.elTimeline.value = this.t.toFixed(1);
          this.elTimeline.style.setProperty('--fp-progress', pct.toFixed(1) + '%');
        }
        if (this.elTime) this.elTime.textContent = this.t.toFixed(1);
        if (this.elPlayIco) this.elPlayIco.textContent = this.playing ? '⏸' : '▶';
        if (this.elPlayLabel) this.elPlayLabel.textContent = this.playing ? 'Пауза' : (this.t >= 20 - 0.001 ? 'Повтор' : 'Старт');
        if (this.elPlay) this.elPlay.classList.toggle('playing', this.playing);
        if (this.elDiseaseName) this.elDiseaseName.textContent = def.name;
        if (this.elPhaseName) this.elPhaseName.textContent = this._phaseName();
        if (this.elMarkerHint) this.elMarkerHint.textContent = this.t < 0.25
          ? '0 с — норма · нажмите «Старт»'
          : 'Маркеры: ' + this.getMarkers().map(m => m.n).join(', ') + ' · нажмите цифру';
        document.querySelectorAll('[data-fd]').forEach(btn => {
          const on = btn.getAttribute('data-fd') === this.disease;
          btn.classList.toggle('active', on);
          btn.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        if (this.elSubtypes) {
          const base = this.getBaseDef();
          const has = !!base.subtypes;
          this.elSubtypes.classList.toggle('hidden', !has);
          document.querySelectorAll('[data-fsub]').forEach(btn => {
            const group = btn.getAttribute('data-subgroup');
            const show = has && group === this.disease;
            btn.classList.toggle('hidden', !show);
            btn.classList.toggle('active', show && btn.getAttribute('data-fsub') === this.subtype);
          });
        }
        document.querySelectorAll('#fundus-table-modal tr[data-row]').forEach(row => {
          row.classList.toggle('active', row.getAttribute('data-row') === this.disease);
        });
        this._uiT = this.t;
      }

      _fitCamera() {
        const cam = (typeof app !== 'undefined' && app.camera) ? app.camera : null;
        if (!cam) return;
        const header = document.querySelector('.top-header');
        const headerH = header ? header.getBoundingClientRect().height : 60;
        const panel = document.getElementById('side-panel');
        const mobile = window.innerWidth <= 768;
        let sideW = 0;
        if (!mobile && panel && getComputedStyle(panel).display !== 'none') {
          sideW = panel.getBoundingClientRect().width;
        }
        const player = this.elPlayer;
        let playerTop = window.innerHeight - (mobile ? 280 : 170);
        if (player && !player.classList.contains('hidden')) {
          const r = player.getBoundingClientRect();
          if (r.height > 0) {
            const bottomPx = parseFloat(getComputedStyle(player).bottom);
            playerTop = Number.isFinite(bottomPx)
              ? window.innerHeight - bottomPx - r.height
              : r.top;
          }
        }
        if (mobile) playerTop = Math.min(playerTop, window.innerHeight - 140);
        const availW = window.innerWidth - sideW - 26;
        const availH = Math.max(160, playerTop - headerH - 18);
        const zoom = this._clamp(Math.min(availW / (this.R * 2 + 18), availH / (this.R * 2 + 18)), 0.3, 1.55);
        const cx = (window.innerWidth - sideW) / 2;
        const cy = (headerH + playerTop) / 2;
        const px = cx - window.innerWidth / 2;
        const py = cy - window.innerHeight / 2;
        cam.zoom = zoom;
        cam.targetZoom = zoom;
        if (cam.pan) cam.pan.x = px; else cam.pan = { x: px, y: py };
        if (cam.pan) cam.pan.y = py;
        if (cam.targetPan) { cam.targetPan.x = px; cam.targetPan.y = py; }
      }

      onEnter() {
        this._active = true;
        document.body.classList.add('fundus-mode');
        document.body.dataset.module = 'fundus';
        document.querySelectorAll('.module-toolbar, .module1-toolbar').forEach(el => el.classList.add('hidden'));
        const pip = document.getElementById('module6-pip');
        if (pip) pip.classList.add('hidden');
        ['module1-toolbar', 'module2-toolbar', 'module3-toolbar', 'module4-toolbar',
          'module5-toolbar', 'practicum-info', 'practicum-toolbar'].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.classList.add('hidden');
        });
        if (this.elPlayer) this.elPlayer.classList.remove('hidden');
        this.elTable && this.elTable.classList.add('hidden');
        this.elBackdrop && this.elBackdrop.classList.add('hidden');
        this._closePopover();
        this._updateUI();
        this._fitCamera();
        setTimeout(() => { if (this._active) this._fitCamera(); }, 60);
        setTimeout(() => { if (this._active) this._fitCamera(); }, 240);
      }

      onExit() {
        this._active = false;
        this.playing = false;
        document.body.classList.remove('fundus-mode');
        document.body.classList.remove('fundus-pop-open');
        if (this.elPlayer) this.elPlayer.classList.add('hidden');
        this.elTable && this.elTable.classList.add('hidden');
        this.elBackdrop && this.elBackdrop.classList.add('hidden');
        this._closePopover();
      }

      update(dt) {
        this.time += Math.min(dt || 0.016, 0.05);
        if (this.playing) {
          this.t = Math.min(20, this.t + Math.min(dt || 0.016, 0.05));
          if (this.t >= 20) this.playing = false;
        }
        if (Math.abs(this.t - this._uiT) > 0.035 || this.playing) this._updateUI();
        if (this.selected) this._positionPopover();
      }

      _markerAlpha(m) {
        return this._smooth(m.show, m.full, this.t);
      }

      handlePointerDown(pt) {
        if (!this._active) return false;
        const cam = (typeof app !== 'undefined' && app.camera) ? app.camera : null;
        const zoom = (cam && cam.zoom) || 1;
        let best = null;
        let bestD = Infinity;
        for (const m of this.getMarkers()) {
          if (this.t < m.show - 0.01) continue;
          const d = Math.hypot(pt.x - m.x, pt.y - m.y);
          if (d < 34 / Math.max(0.35, zoom) && d < bestD) { best = m; bestD = d; }
        }
        if (best) {
          this._openPopover(best);
          return true;
        }
        return false;
      }

      handlePointerMove(pt) {
        if (!this._active) return false;
        const cam = (typeof app !== 'undefined' && app.camera) ? app.camera : null;
        const zoom = (cam && cam.zoom) || 1;
        let hit = null;
        let hitD = Infinity;
        for (const m of this.getMarkers()) {
          if (this.t < m.show - 0.01) continue;
          const d = Math.hypot(pt.x - m.x, pt.y - m.y);
          if (d < 30 / Math.max(0.35, zoom) && d < hitD) { hit = m; hitD = d; }
        }
        this.hovered = hit ? hit.n : null;
        if (this.canvas) this.canvas.style.cursor = hit ? 'pointer' : '';
        return false;
      }

      render(ctx, camera) {
        const zoom = (camera && camera.zoom) || 1;
        const R = this.R;

        // Виньетка офтальмоскопа
        const vig = ctx.createRadialGradient(0, 0, R * 0.82, 0, 0, R + 100);
        vig.addColorStop(0, 'rgba(2, 5, 12, 0)');
        vig.addColorStop(0.52, 'rgba(2, 5, 12, 0.55)');
        vig.addColorStop(1, 'rgba(2, 5, 12, 0.96)');
        ctx.beginPath();
        ctx.arc(0, 0, R + 100, 0, Math.PI * 2);
        ctx.fillStyle = vig;
        ctx.fill();

        ctx.save();
        ctx.beginPath();
        ctx.arc(0, 0, R, 0, Math.PI * 2);
        ctx.clip();

        this._drawBackground(ctx);
        this._drawRNFL(ctx);
        this._drawDeepLesions(ctx);
        this._drawDisc(ctx);
        this._drawVessels(ctx);
        this._drawSuperficialLesions(ctx);
        if (this.disease === 'occlusion' && this.subtype === 'crao') this._drawCRAOVeil(ctx);
        this._drawMacula(ctx);
        this._drawAVCrossings(ctx);
        this._drawSelectedZone(ctx, zoom);
        ctx.restore();

        // Линза/ободок
        ctx.beginPath();
        ctx.arc(0, 0, R, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.22)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, R + 7, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.06)';
        ctx.lineWidth = 10;
        ctx.stroke();

        this._drawMarkers(ctx, zoom);
      }

      _ensureCache() {
        if (this._cache) return;
        const rng = this._rng(0x2C0FFEE);
        const M = this.M;
        const around = (spread, minR) => {
          const a = rng() * Math.PI * 2;
          const r = minR + Math.sqrt(rng()) * (spread - minR);
          return { x: M.x + Math.cos(a) * r, y: M.y + Math.sin(a) * r * 0.78 };
        };
        const C = {
          amdDrusen: [], amdAtrophy: [], drMicro: [], drHeme: [], drExud: [],
          drCotton: [], drIrma: [], htnHeme: [], htnCotton: [], crvoHeme: [],
          nv: [], drance: []
        };
        for (let i = 0; i < 54; i++) {
          const p = around(112, 20);
          C.amdDrusen.push({ x: p.x, y: p.y, r: 1.2 + rng() * 3.4, a: 0.4 + rng() * 0.5 });
        }
        for (let i = 0; i < 11; i++) {
          const p = around(78, 24);
          C.amdAtrophy.push({ x: p.x, y: p.y, rx: 8 + rng() * 19, ry: 6 + rng() * 14, rot: rng() * Math.PI });
        }
        for (let i = 0; i < 150; i++) {
          const p = around(210, 34);
          C.drMicro.push({ x: p.x, y: p.y, r: 0.7 + rng() * 1.8, a: 0.4 + rng() * 0.6 });
        }
        for (let i = 0; i < 46; i++) {
          const p = around(220, 44);
          C.drHeme.push({ x: p.x, y: p.y, r: 1.8 + rng() * 5.8, a: 0.45 + rng() * 0.55 });
        }
        for (let i = 0; i < 62; i++) {
          const p = around(98, 48);
          C.drExud.push({ x: p.x, y: p.y, r: 1.2 + rng() * 3.1 });
        }
        for (let i = 0; i < 16; i++) {
          const p = around(185, 70);
          C.drCotton.push({ x: p.x, y: p.y, r: 4 + rng() * 8 });
        }
        for (let i = 0; i < 20; i++) {
          const p = around(215, 105);
          C.drIrma.push({ x: p.x, y: p.y, r: 3 + rng() * 6, rot: rng() * Math.PI });
        }
        for (let i = 0; i < 36; i++) {
          const a = -2.75 + rng() * 2.0;
          const r = 62 + rng() * 140;
          C.htnHeme.push({ x: this.D.x + Math.cos(a) * r, y: this.D.y + Math.sin(a) * r, r: 3.5 + rng() * 9, rot: a + 1.57 });
        }
        for (let i = 0; i < 25; i++) {
          const a = -2.9 + rng() * 2.1;
          const r = 58 + rng() * 138;
          C.htnCotton.push({ x: this.D.x + Math.cos(a) * r, y: this.D.y + Math.sin(a) * r, r: 4.5 + rng() * 8.5 });
        }
        for (let i = 0; i < 92; i++) {
          const a = rng() * Math.PI * 2;
          const r = 54 + Math.sqrt(rng()) * 236;
          const x = Math.cos(a) * r, y = Math.sin(a) * r;
          if (Math.hypot(x - M.x, y - M.y) < 44) continue;
          C.crvoHeme.push({ x, y, r: 5 + rng() * 14, rot: a + (rng() - 0.5) * 0.45 });
        }
        for (let i = 0; i < 26; i++) {
          const a = rng() * Math.PI * 2;
          const r = 42 + Math.sqrt(rng()) * 72;
          C.nv.push({ x: this.D.x + Math.cos(a) * r, y: this.D.y + Math.sin(a) * r, r: 3 + rng() * 5, a: rng() * Math.PI });
        }
        C.drance = { x: -66, y: -52, rot: -0.9 };
        this._cache = C;
      }

      _drawBackground(ctx) {
        const R = this.R;
        const g = ctx.createRadialGradient(this.M.x, this.M.y, 20, 0, 0, R);
        g.addColorStop(0, '#a94728');
        g.addColorStop(0.35, '#8c301d');
        g.addColorStop(0.68, '#5e1b12');
        g.addColorStop(0.9, '#38100a');
        g.addColorStop(1, '#1d0605');
        ctx.beginPath();
        ctx.arc(0, 0, R, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();

        // Хориоидальные пятна/дольки
        this.patches.forEach(p => {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.beginPath();
          ctx.ellipse(0, 0, p.rx, p.ry, 0, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 137, 86, ' + p.a + ')';
          ctx.fill();
          ctx.restore();
        });

        // Хориокапиллярные полосы
        this.choriocap.forEach(c => {
          ctx.beginPath();
          ctx.arc(0, 0, c.r0, c.a0, c.a0 + c.len);
          ctx.strokeStyle = 'rgba(255, 118, 75, ' + c.a + ')';
          ctx.lineWidth = c.w;
          ctx.stroke();
        });

        // Глубокие хориоидальные сосуды
        this.choroidVessels.forEach(c => {
          ctx.beginPath();
          ctx.arc(0, 0, c.r0 + c.bend, c.a0, c.a0 + c.len);
          ctx.strokeStyle = 'rgba(64, 13, 10, ' + c.a + ')';
          ctx.lineWidth = c.w;
          ctx.lineCap = 'round';
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(0, 0, c.r0 + c.bend - 1.2, c.a0 + 0.02, c.a0 + c.len - 0.02);
          ctx.strokeStyle = 'rgba(232, 125, 82, ' + (c.a * 0.42) + ')';
          ctx.lineWidth = Math.max(0.7, c.w * 0.3);
          ctx.stroke();
        });

        // Пигментная зернистость
        this.speckles.forEach(s => {
          ctx.fillStyle = 'rgba(32, 7, 5, ' + s.a + ')';
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        });

        // Периферическая тень
        const sh = ctx.createRadialGradient(0, 0, R * 0.7, 0, 0, R);
        sh.addColorStop(0, 'rgba(0, 0, 0, 0)');
        sh.addColorStop(1, 'rgba(0, 0, 0, 0.5)');
        ctx.beginPath();
        ctx.arc(0, 0, R, 0, Math.PI * 2);
        ctx.fillStyle = sh;
        ctx.fill();

        // Венозный застой при ЦВС: тёмно-красный тон
        if (this.disease === 'occlusion' && this.subtype === 'crvo') {
          const a = this._smooth(2, 7, this.t);
          const rg = ctx.createRadialGradient(0, 0, 30, 0, 0, R);
          rg.addColorStop(0, 'rgba(112, 8, 20, ' + (0.2 * a) + ')');
          rg.addColorStop(0.7, 'rgba(96, 8, 18, ' + (0.14 * a) + ')');
          rg.addColorStop(1, 'rgba(60, 4, 10, ' + (0.3 * a) + ')');
          ctx.beginPath();
          ctx.arc(0, 0, R, 0, Math.PI * 2);
          ctx.fillStyle = rg;
          ctx.fill();
        }
      }

      _drawRNFL(ctx) {
        const D = this.D;
        this.rnfl.forEach(s => {
          const x0 = D.x + Math.cos(s.a) * s.r0;
          const y0 = D.y + Math.sin(s.a) * s.r0;
          const x1 = D.x + Math.cos(s.a) * (s.r0 + s.len);
          const y1 = D.y + Math.sin(s.a) * (s.r0 + s.len);
          const bend = Math.sin(s.a * 3.1) * 10;
          const cx = (x0 + x1) / 2 - Math.sin(s.a) * bend;
          const cy = (y0 + y1) / 2 + Math.cos(s.a) * bend;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.quadraticCurveTo(cx, cy, x1, y1);
          ctx.strokeStyle = 'rgba(255, 218, 184, ' + s.a2 + ')';
          ctx.lineWidth = s.w;
          ctx.lineCap = 'round';
          ctx.stroke();
        });
      }

      _drawDeepLesions(ctx) {
        this._ensureCache();
        const C = this._cache;
        const p = this.t / 20;

        if (this.disease === 'amd') {
          // Друзы под РПЭ
          const atA = this.subtype === 'dry' ? this._smooth(7, 15, this.t) : 0;
          const drusenOnset = this._smooth(0.8, 6, this.t);
          const drusenA = drusenOnset * (this.subtype === 'wet'
            ? (1 - this._smooth(6, 12, this.t) * 0.6)
            : (0.35 + 0.65 * p) * (1 - 0.52 * atA));
          if (drusenA > 0.01) {
            C.amdDrusen.forEach(d => {
              if (atA > 0.18 && Math.hypot(d.x - this.M.x, d.y - this.M.y) < 64) return;
              const g = ctx.createRadialGradient(d.x - d.r * 0.3, d.y - d.r * 0.3, 0.3, d.x, d.y, d.r);
              g.addColorStop(0, 'rgba(255, 242, 195, ' + (0.42 * drusenA * d.a + 0.04) + ')');
              g.addColorStop(0.72, 'rgba(226, 190, 112, ' + (0.3 * drusenA * d.a + 0.02) + ')');
              g.addColorStop(1, 'rgba(160, 112, 44, 0)');
              ctx.beginPath();
              ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
              ctx.fillStyle = g;
              ctx.fill();
            });
          }
        }

        if (this.disease === 'glaucoma') {
          const ppa = this._smooth(4, 15, this.t);
          if (ppa > 0.01) {
            ctx.save();
            ctx.translate(this.D.x, this.D.y);
            ctx.rotate(-0.1);
            ctx.beginPath();
            ctx.ellipse(0, 0, 54, 60, 0, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(249, 222, 180, ' + (0.58 * ppa) + ')';
            ctx.lineWidth = 12 + 10 * ppa;
            ctx.stroke();
            ctx.beginPath();
            ctx.ellipse(0, 0, 63, 69, 0, -1.65, 1.55);
            ctx.strokeStyle = 'rgba(224, 173, 110, ' + (0.46 * ppa) + ')';
            ctx.lineWidth = 6;
            ctx.stroke();
            // Просвечивающие хориоидальные сосуды в бета-зоне
            for (let i = 0; i < 9; i++) {
              const th = 1.75 + i * 0.16;
              ctx.beginPath();
              ctx.moveTo(Math.cos(th) * 59, Math.sin(th) * 64);
              ctx.lineTo(Math.cos(th) * (73 + (i % 3) * 4), Math.sin(th) * (78 + (i % 3) * 4));
              ctx.strokeStyle = 'rgba(124, 61, 38, ' + (0.32 * ppa) + ')';
              ctx.lineWidth = 1.6;
              ctx.stroke();
            }
            ctx.restore();
          }
        }
      }

      _wavy(pts, amp, freq, phase) {
        const out = [];
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const q = pts[Math.min(pts.length - 1, i + 1)];
          const r = pts[Math.max(0, i - 1)];
          const dx = q.x - r.x, dy = q.y - r.y;
          const len = Math.hypot(dx, dy) || 1;
          const off = Math.sin(i * freq + phase) * amp;
          out.push({ x: p.x - dy / len * off, y: p.y + dx / len * off });
        }
        return out;
      }

      _strokePath(ctx, pts, width, color) {
        if (!pts || pts.length < 2) return;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length - 1; i++) {
          const mx = (pts[i].x + pts[i + 1].x) / 2;
          const my = (pts[i].y + pts[i + 1].y) / 2;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      }

      _drawVessels(ctx) {
        const p = this.t / 20;
        const htn = this.disease === 'hypertension';
        const dr = this.disease === 'diabetes';
        const gl = this.disease === 'glaucoma';
        const occl = this.disease === 'occlusion';
        const crvo = occl && this.subtype === 'crvo';
        const crao = occl && this.subtype === 'crao';
        const constrict = htn ? this._smooth(0, 6, this.t) : 0;
        const sclero = htn ? this._smooth(5, 14, this.t) : 0;
        const malignant = htn ? this._smooth(13, 19, this.t) : 0;
        const crvoP = crvo ? this._smooth(1.5, 7, this.t) : 0;
        const craoP = crao ? this._smooth(1, 4, this.t) : 0;
        const drP = dr ? this._smooth(1, 18, this.t) : 0;

        const drawSet = (kind) => {
          this.vessels.forEach(v => {
            if (v.kind !== kind) return;
            const isVein = kind === 'vein';
            let pts = v.pts;
            let w = v.w;
            let color;
            let reflex = 0;
            let reflexColor = 'rgba(255, 218, 196, 0.18)';

            if (htn) {
              if (isVein) {
                w *= 1 + malignant * 0.16;
                color = 'rgba(' + Math.round(112 - malignant * 12) + ', 25, 33, ' + (0.86 + malignant * 0.08) + ')';
              } else {
                w *= (1 - 0.2 * constrict) * (1 - 0.12 * sclero) * (1 + 0.05 * malignant);
                color = sclero > 0.05
                  ? 'rgba(' + Math.round(226 + 18 * sclero) + ', ' + Math.round(105 + 62 * sclero) + ', ' + Math.round(82 + 42 * sclero) + ', 0.94)'
                  : 'rgba(231, 100, 78, 0.9)';
                reflex = 0.25 + 0.62 * sclero;
                reflexColor = 'rgba(255, ' + Math.round(224 + 20 * sclero) + ', ' + Math.round(186 + 40 * sclero) + ', ' + reflex + ')';
              }
            } else if (dr) {
              if (isVein) {
                w *= 1 + drP * 0.1;
                color = 'rgba(112, 24, 34, 0.88)';
              } else {
                w *= 1 - drP * 0.07;
                color = 'rgba(228, 94, 74, 0.9)';
              }
              if (this.t > 13) {
                pts = this._wavy(pts, 1.1 + drP * 1.4, 1.9, 0.4);
              }
            } else if (gl) {
              if (isVein) { w *= 0.98; color = 'rgba(110, 25, 32, 0.87)'; }
              else { w *= 1; color = 'rgba(225, 96, 76, 0.88)'; }
            } else if (crvo) {
              if (isVein) {
                w *= 1 + 0.7 * crvoP;
                pts = this._wavy(pts, 4 + crvoP * 10, 1.55, 0.2);
                color = 'rgba(92, 13, 25, 0.94)';
              } else {
                w *= 1 - 0.04 * crvoP;
                color = 'rgba(228, 95, 74, 0.9)';
              }
            } else if (crao) {
              if (isVein) {
                color = 'rgba(112, 26, 33, 0.84)';
              } else {
                w *= 1 - 0.5 * craoP;
                color = 'rgba(236, 139, 116, ' + (0.88 - 0.18 * craoP) + ')';
              }
            } else {
              color = isVein ? 'rgba(112, 25, 33, 0.88)' : 'rgba(230, 99, 78, 0.9)';
            }

            if (v.main) {
              // Тень сосуда
              this._strokePath(ctx, pts, w + 1.6, 'rgba(52, 8, 10, 0.2)');
            }
            this._strokePath(ctx, pts, w, color);
            if (!isVein) {
              const rw = Math.max(0.5, w * 0.2);
              this._strokePath(ctx, pts, rw, htn && sclero > 0.15 ? reflexColor : 'rgba(255, 214, 190, 0.22)');
              if (htn && sclero > 0.6) {
                this._strokePath(ctx, pts, Math.max(0.45, w * 0.07), 'rgba(255, 246, 220, ' + (0.08 + 0.16 * sclero) + ')');
              }
            } else if (dr && this.t > 13 && v.main) {
              // Чёткообразность вен
              for (let i = 1; i < pts.length - 1; i += 2) {
                const q = pts[i];
                ctx.beginPath();
                ctx.arc(q.x, q.y, w * (0.48 + 0.08 * Math.sin(i * 2.3)), 0, Math.PI * 2);
                ctx.fillStyle = color;
                ctx.fill();
              }
            } else if (crvo && isVein && v.main) {
              // Полнокровие: мягкий ореол вокруг вен
              this._strokePath(ctx, pts, w + 4, 'rgba(130, 22, 30, 0.12)');
            }
          });
        };
        drawSet('vein');
        drawSet('artery');

        // CRAO: фрагментированный кровоток («бокс-кары»)
        if (crao && craoP > 0.05) {
          const box = this._smooth(1, 4, this.t) * (1 - this._smooth(12, 20, this.t) * 0.65);
          this.vessels.filter(v => v.kind === 'artery').forEach(v => {
            ctx.save();
            ctx.globalAlpha = craoP * box * 0.72;
            ctx.setLineDash([4, 10]);
            this._strokePath(ctx, v.pts, Math.max(0.6, v.w * 0.38), 'rgba(255, 231, 204, 0.8)');
            ctx.restore();
          });
        }
      }

      _drawAVCrossings(ctx) {
        if (this.disease !== 'hypertension' || this.t < 7) return;
        const a = this._smooth(7, 16, this.t);
        this.crossings.forEach(c => {
          ctx.save();
          ctx.translate(c.x, c.y);
          ctx.rotate(c.angle);
          // Венозный «изгиб» и локальное сужение (Салюс–Гунн)
          ctx.beginPath();
          ctx.moveTo(-30, 0);
          ctx.quadraticCurveTo(-14, -12, -2, -3);
          ctx.quadraticCurveTo(10, 5, 28, 0);
          ctx.strokeStyle = 'rgba(74, 9, 18, ' + (0.42 + 0.5 * a) + ')';
          ctx.lineWidth = 9.5;
          ctx.lineCap = 'round';
          ctx.stroke();
          ctx.beginPath();
          ctx.ellipse(-5, 0, 11, 4.4, 0, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(66, 8, 16, ' + (0.45 + 0.45 * a) + ')';
          ctx.fill();
          // Склерозированная артериола поверх вены
          ctx.beginPath();
          ctx.moveTo(-24, -1);
          ctx.quadraticCurveTo(0, -3.2, 24, -1);
          ctx.strokeStyle = 'rgba(255, 192, 140, ' + (0.7 + 0.28 * a) + ')';
          ctx.lineWidth = 4.2;
          ctx.lineCap = 'round';
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(-12, -0.7);
          ctx.quadraticCurveTo(0, -2.1, 12, -0.7);
          ctx.strokeStyle = 'rgba(255, 245, 222, ' + (0.2 + 0.55 * a) + ')';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          // Тонкий пигментный штрих
          ctx.beginPath();
          ctx.moveTo(-9, 4);
          ctx.lineTo(9, 4);
          ctx.strokeStyle = 'rgba(74, 16, 12, ' + (0.35 * a) + ')';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.restore();
        });
      }

      _drawDisc(ctx) {
        const D = this.D;
        const htn = this.disease === 'hypertension';
        const gl = this.disease === 'glaucoma';
        const occl = this.disease === 'occlusion';
        const crvo = occl && this.subtype === 'crvo';
        const crao = occl && this.subtype === 'crao';
        const edema = (htn ? this._smooth(13, 19, this.t) : 0) + (crvo ? this._smooth(3.5, 8, this.t) : 0);
        const glc = gl ? this._smooth(4, 18, this.t) : 0;
        const cdr = gl ? (0.31 + 0.51 * this._smooth(1, 20, this.t)) : (crvo ? 0.34 : 0.3);
        const rimR = 44, rimY = 49;

        // Перипапиллярный светлый серп (склеральный край)
        ctx.save();
        ctx.translate(D.x, D.y);
        ctx.rotate(-0.08);
        const outer = ctx.createRadialGradient(8, 4, 6, 0, 0, rimR + 20);
        outer.addColorStop(0, 'rgba(255, 224, 186, 0.7)');
        outer.addColorStop(0.66, 'rgba(223, 170, 115, 0.5)');
        outer.addColorStop(1, 'rgba(126, 67, 42, 0)');
        ctx.beginPath();
        ctx.ellipse(0, 0, rimR + 15, rimY + 16, 0, 0, Math.PI * 2);
        ctx.fillStyle = outer;
        ctx.fill();

        // Отёчный ореол: несколько мягких колец
        if (edema > 0.01) {
          for (let k = 0; k < 4; k++) {
            ctx.beginPath();
            ctx.ellipse(0, 0, rimR + 8 + k * 8, rimY + 9 + k * 9, 0, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(255, 206, 154, ' + (0.24 - k * 0.045) * edema + ')';
            ctx.lineWidth = 7 + k * 3;
            ctx.stroke();
          }
        }

        // Нейроретинальный поясок: тёплый розово-оранжевый
        const rim = ctx.createRadialGradient(-6, -8, 3, 4, 4, rimR + 4);
        if (crao) {
          rim.addColorStop(0, '#f4d9b4');
          rim.addColorStop(0.7, '#e2bc91');
          rim.addColorStop(1, '#b9895f');
        } else if (crvo) {
          rim.addColorStop(0, '#e8a480');
          rim.addColorStop(0.68, '#cc7a58');
          rim.addColorStop(1, '#9b4b38');
        } else {
          rim.addColorStop(0, '#e08a5a');
          rim.addColorStop(0.62, '#c86f47');
          rim.addColorStop(1, '#91462f');
        }
        ctx.beginPath();
        ctx.ellipse(0, 0, rimR, rimY, 0, 0, Math.PI * 2);
        ctx.fillStyle = rim;
        ctx.fill();

        // Радиальная исчерченность пояска
        for (let i = 0; i < 54; i++) {
          const a = i / 54 * Math.PI * 2;
          const r0 = rimR * (0.7 + 0.04 * Math.sin(i * 2.7));
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * (rimR * cdr + 3), Math.sin(a) * (rimY * cdr + 3));
          ctx.lineTo(Math.cos(a) * r0, Math.sin(a) * r0 * (rimY / rimR));
          ctx.strokeStyle = 'rgba(255, 210, 176, ' + (0.06 + (i % 3) * 0.025) + ')';
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }

        // Глаукомные выемки пояска
        if (gl) {
          const thin = this._smooth(2, 18, this.t);
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(0, 0, rimR + 1, rimY + 1, 0, 0, Math.PI * 2);
          ctx.clip();
          const notch = (a0, a1, strength) => {
            ctx.beginPath();
            ctx.ellipse(0, 0, rimR, rimY, 0, a0, a1);
            ctx.strokeStyle = 'rgba(225, 187, 150, ' + (0.5 * thin * strength) + ')';
            ctx.lineWidth = 11;
            ctx.stroke();
            ctx.beginPath();
            ctx.ellipse(0, 0, rimR, rimY, 0, a0 + 0.04, a1 - 0.04);
            ctx.strokeStyle = 'rgba(112, 60, 38, ' + (0.52 * thin * strength) + ')';
            ctx.lineWidth = 3.2;
            ctx.stroke();
          };
          notch(0.55, 1.16, 1);
          notch(-1.72, -1.16, 0.75);
          ctx.restore();
        }

        // Экскавация с чёткой границей
        const crx = rimR * cdr, cry = rimY * cdr;
        ctx.beginPath();
        ctx.ellipse(0, 0, crx + 2.2, cry + 2.2, 0, 0, Math.PI * 2);
        ctx.strokeStyle = gl ? 'rgba(76, 36, 20, 0.72)' : 'rgba(112, 56, 32, 0.42)';
        ctx.lineWidth = gl ? 3.4 : 2.4;
        ctx.stroke();

        const cup = ctx.createRadialGradient(-crx * 0.18, -cry * 0.24, 1, 2, 3, Math.max(crx, cry));
        if (gl) {
          const mix = (a, b) => Math.round(a + (b - a) * glc);
          cup.addColorStop(0, 'rgb(' + mix(255, 126) + ',' + mix(237, 106) + ',' + mix(201, 77) + ')');
          cup.addColorStop(0.45, 'rgb(' + mix(246, 162) + ',' + mix(213, 133) + ',' + mix(164, 99) + ')');
          cup.addColorStop(0.82, 'rgb(' + mix(201, 124) + ',' + mix(140, 92) + ',' + mix(85, 64) + ')');
          cup.addColorStop(1, 'rgb(' + mix(201, 86) + ',' + mix(140, 57) + ',' + mix(85, 38) + ')');
        } else if (crao) {
          cup.addColorStop(0, '#fff7df');
          cup.addColorStop(0.7, '#f5e0b8');
          cup.addColorStop(1, '#d5a473');
        } else {
          cup.addColorStop(0, '#ffedc9');
          cup.addColorStop(0.62, '#f6d5a4');
          cup.addColorStop(1, '#c98c55');
        }
        ctx.beginPath();
        ctx.ellipse(0, 0, crx, cry, 0, 0, Math.PI * 2);
        ctx.fillStyle = cup;
        ctx.fill();

        // Тень верхнего края чаши и глубина
        ctx.beginPath();
        ctx.ellipse(0, -cry * 0.16, crx * 0.9, cry * 0.48, 0, Math.PI, Math.PI * 2);
        ctx.strokeStyle = 'rgba(93, 47, 25, ' + (0.2 + cdr * 0.4) + ')';
        ctx.lineWidth = 3;
        ctx.stroke();
        if (cdr > 0.42) {
          const deep = ctx.createRadialGradient(crx * 0.12, cry * 0.2, 1, 0, 0, crx);
          const deepA = gl ? (cdr - 0.42) * 0.9 : (cdr - 0.4) * 1.7;
          deep.addColorStop(0, 'rgba(58, 30, 17, ' + deepA + ')');
          deep.addColorStop(0.65, 'rgba(96, 54, 29, ' + ((cdr - 0.4) * 0.8) + ')');
          deep.addColorStop(1, 'rgba(160, 104, 60, 0)');
          ctx.beginPath();
          ctx.ellipse(0, 0, crx, cry, 0, 0, Math.PI * 2);
          ctx.fillStyle = deep;
          ctx.fill();
        }

        // Поры решётчатой пластинки
        if (gl && cdr > 0.48) {
          const dots = 22;
          for (let i = 0; i < dots; i++) {
            const a = i * 2.399;
            const rr = Math.sqrt(i / dots) * 0.86;
            ctx.beginPath();
            ctx.arc(Math.cos(a) * crx * rr, Math.sin(a) * cry * rr, 1 + (i % 3) * 0.4, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(214, 194, 170, ' + (0.18 + 0.5 * glc) + ')';
            ctx.fill();
          }
        }

        // Центральный сосудистый пучок
        ctx.beginPath();
        ctx.moveTo(-10, -11);
        ctx.bezierCurveTo(-4, -2, 3, 6, crx * 0.72, cry * 0.5);
        ctx.strokeStyle = 'rgba(126, 42, 37, 0.88)';
        ctx.lineWidth = 4.2;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-5, -9);
        ctx.bezierCurveTo(2, 0, 8, 5, crx * 0.6, cry * 0.62);
        ctx.strokeStyle = 'rgba(226, 106, 82, 0.8)';
        ctx.lineWidth = 2.4;
        ctx.stroke();

        // Бледность при ЦАС
        if (crao) {
          ctx.beginPath();
          ctx.ellipse(0, 0, rimR * 0.97, rimY * 0.97, 0, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 244, 214, ' + (0.3 * this._smooth(1, 4, this.t)) + ')';
          ctx.fill();
        }
        ctx.restore();
      }

      _drawMacula(ctx) {
        const M = this.M;
        const p = this.t / 20;
        const amd = this.disease === 'amd';
        const dr = this.disease === 'diabetes';
        const crvo = this.disease === 'occlusion' && this.subtype === 'crvo';
        const crao = this.disease === 'occlusion' && this.subtype === 'crao';
        const htn = this.disease === 'hypertension';
        const dryAt = amd && this.subtype === 'dry' ? this._smooth(7, 15, this.t) : 0;

        // Макулярный пигмент
        const base = ctx.createRadialGradient(M.x, M.y, 3, M.x, M.y, 58);
        base.addColorStop(0, 'rgba(62, 17, 12, 0.72)');
        base.addColorStop(0.45, 'rgba(92, 29, 18, 0.4)');
        base.addColorStop(1, 'rgba(110, 42, 28, 0)');
        ctx.beginPath();
        ctx.arc(M.x, M.y, 58, 0, Math.PI * 2);
        ctx.fillStyle = base;
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(M.x, M.y, 58, 46, -0.15, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 196, 150, 0.045)';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        if (amd) {
          const blob = (cx, cy, rx, ry, fill, rot) => {
            ctx.beginPath();
            for (let i = 0; i <= 20; i++) {
              const th = i / 20 * Math.PI * 2;
              const wob = 0.88 + 0.1 * Math.sin(i * 2.7 + 0.8) + 0.045 * Math.cos(i * 4.3);
              const xx = cx + Math.cos(th) * rx * wob;
              const yy = cy + Math.sin(th) * ry * wob;
              if (i === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
            }
            ctx.closePath();
            ctx.fillStyle = fill;
            ctx.fill();
            if (rot) {
              ctx.strokeStyle = rot;
              ctx.lineWidth = 1.3;
              ctx.stroke();
            }
          };

          if (this.subtype === 'wet') {
            const cnv = this._smooth(5, 13, this.t);
            if (cnv > 0.01) {
              // Серо-зелёная хориоидальная неоваскулярная мембрана
              const g = ctx.createRadialGradient(M.x + 6, M.y + 5, 2, M.x + 2, M.y + 3, 60);
              g.addColorStop(0, 'rgba(83, 92, 68, ' + (0.82 * cnv) + ')');
              g.addColorStop(0.5, 'rgba(113, 103, 72, ' + (0.64 * cnv) + ')');
              g.addColorStop(0.82, 'rgba(134, 104, 66, ' + (0.34 * cnv) + ')');
              g.addColorStop(1, 'rgba(140, 90, 58, 0)');
              blob(M.x + 3, M.y + 4, 58, 44, g);

              // Сосуды ХНВ
              for (let i = 0; i < 12; i++) {
                const th = i / 12 * Math.PI * 2 + 0.3;
                ctx.beginPath();
                ctx.moveTo(M.x + 3, M.y + 4);
                ctx.quadraticCurveTo(
                  M.x + 3 + Math.cos(th + 0.7) * 22,
                  M.y + 4 + Math.sin(th + 0.7) * 16,
                  M.x + 3 + Math.cos(th) * (35 + (i % 3) * 6),
                  M.y + 4 + Math.sin(th) * (27 + (i % 3) * 5)
                );
                ctx.strokeStyle = 'rgba(92, 26, 28, ' + (0.55 * cnv) + ')';
                ctx.lineWidth = 0.9;
                ctx.stroke();
              }

              // Серозная отслойка нейроэпителия
              const sr = this._smooth(6, 14, this.t);
              ctx.beginPath();
              ctx.ellipse(M.x + 4, M.y + 2, 68 + sr * 12, 53 + sr * 9, -0.18, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(255, 214, 154, ' + (0.07 * sr) + ')';
              ctx.fill();
              ctx.strokeStyle = 'rgba(255, 225, 178, ' + (0.34 * sr) + ')';
              ctx.lineWidth = 2;
              ctx.stroke();
              ctx.beginPath();
              ctx.ellipse(M.x + 4, M.y + 2, 76 + sr * 12, 60 + sr * 9, -0.18, 0, Math.PI * 2);
              ctx.strokeStyle = 'rgba(255, 205, 150, ' + (0.12 * sr) + ')';
              ctx.lineWidth = 7;
              ctx.stroke();
            }

            // Субретинальные геморрагии
            const hem = this._smooth(9, 16, this.t);
            if (hem > 0.01) {
              const pools = [[-20, 16, 44, 30, 0.5], [17, -10, 31, 21, -0.35], [-6, 38, 26, 17, 0.2], [37, 22, 17, 13, 0.6]];
              pools.forEach((q, qi) => {
                const hg = ctx.createRadialGradient(M.x + q[0], M.y + q[1], 1, M.x + q[0], M.y + q[1], q[2]);
                hg.addColorStop(0, 'rgba(112, 8, 20, ' + ((0.9 - qi * 0.11) * hem) + ')');
                hg.addColorStop(0.62, 'rgba(151, 14, 26, ' + ((0.78 - qi * 0.1) * hem) + ')');
                hg.addColorStop(1, 'rgba(104, 8, 17, 0)');
                blob(M.x + q[0], M.y + q[1], q[2], q[3], hg, qi === 0 ? 'rgba(86, 6, 14, ' + (0.35 * hem) + ')' : null);
              });
              // Тёмный сгусток у фовеолы
              ctx.beginPath();
              ctx.ellipse(M.x - 8, M.y + 12, 15, 11, 0.4, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(74, 5, 12, ' + (0.72 * hem) + ')';
              ctx.fill();
            }

            // Твёрдые экссудаты по краю
            const ex = this._smooth(11, 17, this.t);
            if (ex > 0.01) {
              for (let i = 0; i < 12; i++) {
                const th = i / 12 * Math.PI * 2 + 0.15;
                const rr = 76 + (i % 4) * 6;
                this._drusenSpot(ctx, M.x + Math.cos(th) * rr, M.y + Math.sin(th) * rr * 0.72, 1.5 + (i % 3) * 0.6, ex * 0.9);
              }
            }

            // Фиброзный дисковидный рубец
            const fib = this._smooth(15, 20, this.t);
            if (fib > 0.01) {
              const fg = ctx.createRadialGradient(M.x - 2, M.y - 1, 2, M.x, M.y, 32);
              fg.addColorStop(0, 'rgba(232, 223, 203, ' + (0.72 * fib) + ')');
              fg.addColorStop(0.65, 'rgba(199, 184, 155, ' + (0.52 * fib) + ')');
              fg.addColorStop(1, 'rgba(180, 160, 132, ' + (0.18 * fib) + ')');
              blob(M.x + 1, M.y + 1, 30, 22, fg, 'rgba(244, 235, 216, ' + (0.38 * fib) + ')');
              ctx.beginPath();
              ctx.arc(M.x + 1, M.y + 1, 9, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(180, 133, 95, ' + (0.35 * fib) + ')';
              ctx.fill();
            }
          } else {
            const at = this._smooth(7, 15, this.t);
            if (at > 0.01) {
              // Географическая атрофия: единая зона с неровным краем
              const cx = M.x + 1, cy = M.y + 1;
              const path = (rx, ry, ph) => {
                ctx.beginPath();
                for (let i = 0; i <= 56; i++) {
                  const th = i / 56 * Math.PI * 2;
                  const wob = 1 + 0.06 * Math.sin(th * 3 + ph) + 0.035 * Math.cos(th * 5 - ph * 2);
                  const xx = cx + Math.cos(th) * rx * wob;
                  const yy = cy + Math.sin(th) * ry * wob;
                  if (i === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
                }
                ctx.closePath();
              };
              const rx = 44 + at * 15, ry = 31 + at * 11;
              ctx.save();
              path(rx, ry, 0.7);
              const ag = ctx.createRadialGradient(cx - 4, cy - 3, 2, cx, cy, rx);
              ag.addColorStop(0, 'rgba(246, 213, 166, ' + (0.86 * at) + ')');
              ag.addColorStop(0.62, 'rgba(233, 188, 133, ' + (0.78 * at) + ')');
              ag.addColorStop(0.9, 'rgba(205, 148, 97, ' + (0.6 * at) + ')');
              ag.addColorStop(1, 'rgba(178, 112, 72, ' + (0.3 * at) + ')');
              ctx.fillStyle = ag;
              ctx.fill();
              ctx.restore();
              // Внутренняя более светлая зона
              ctx.save();
              path(rx * 0.7, ry * 0.68, 2.1);
              ctx.fillStyle = 'rgba(250, 224, 181, ' + (0.5 * at) + ')';
              ctx.fill();
              ctx.restore();
              // Хориоидальные сосуды и гранулярность в зоне атрофии
              ctx.save();
              path(rx * 0.92, ry * 0.92, 0.7);
              ctx.clip();
              for (let i = 0; i < 6; i++) {
                const a = i * 1.05 + 0.2;
                ctx.beginPath();
                ctx.moveTo(cx + Math.cos(a) * 6, cy + Math.sin(a) * 5);
                ctx.quadraticCurveTo(
                  cx + Math.cos(a + 0.26) * rx * 0.46,
                  cy + Math.sin(a + 0.26) * ry * 0.46,
                  cx + Math.cos(a) * rx * 0.98,
                  cy + Math.sin(a) * ry * 0.98
                );
                ctx.strokeStyle = 'rgba(128, 53, 36, ' + (0.24 * at) + ')';
                ctx.lineWidth = 1.3;
                ctx.stroke();
              }
              for (let i = 0; i < 20; i++) {
                const a = i * 2.399;
                const rr = Math.sqrt((i + 1) / 21) * 0.78;
                ctx.beginPath();
                ctx.arc(cx + Math.cos(a) * rx * rr, cy + Math.sin(a) * ry * rr, 0.7 + (i % 3) * 0.5, 0, Math.PI * 2);
                ctx.fillStyle = i % 3 === 0
                  ? 'rgba(118, 50, 30, ' + (0.14 * at) + ')'
                  : 'rgba(255, 238, 203, ' + (0.16 * at) + ')';
                ctx.fill();
              }
              ctx.restore();
              // Чёткая граница атрофии
              path(rx, ry, 0.7);
              ctx.strokeStyle = 'rgba(80, 36, 23, ' + (0.34 * at) + ')';
              ctx.lineWidth = 1.5;
              ctx.stroke();
              // Пигментные глыбки по краю
              if (at > 0.55) {
                for (let i = 0; i < 7; i++) {
                  const th = i * 1.7 + 0.3;
                  ctx.beginPath();
                  ctx.arc(cx + Math.cos(th) * rx * 0.94, cy + Math.sin(th) * ry * 0.94, 1.3 + (i % 3) * 0.6, 0, Math.PI * 2);
                  ctx.fillStyle = 'rgba(72, 30, 20, ' + (0.22 * at) + ')';
                  ctx.fill();
                }
              }
            }
          }
        }

        if (dr) {
          const edema = this._smooth(6, 13, this.t);
          if (edema > 0.01) {
            const g = ctx.createRadialGradient(M.x, M.y, 3, M.x, M.y, 54);
            g.addColorStop(0, 'rgba(255, 208, 158, ' + (0.25 * edema) + ')');
            g.addColorStop(0.6, 'rgba(255, 188, 136, ' + (0.18 * edema) + ')');
            g.addColorStop(1, 'rgba(255, 170, 120, 0)');
            ctx.beginPath();
            ctx.arc(M.x, M.y, 54, 0, Math.PI * 2);
            ctx.fillStyle = g;
            ctx.fill();
            // Кистозные полости
            for (let i = 0; i < 5; i++) {
              const a = i * 1.9 + 0.4;
              ctx.beginPath();
              ctx.ellipse(M.x + Math.cos(a) * 19, M.y + Math.sin(a) * 15, 5 + i, 4 + i * 0.6, a, 0, Math.PI * 2);
              ctx.strokeStyle = 'rgba(255, 224, 186, ' + (0.18 * edema) + ')';
              ctx.lineWidth = 1.2;
              ctx.stroke();
            }
          }
        }

        if (crvo) {
          const me = this._smooth(3, 8, this.t);
          if (me > 0.01) {
            const g = ctx.createRadialGradient(M.x, M.y, 2, M.x, M.y, 70);
            g.addColorStop(0, 'rgba(255, 223, 176, ' + (0.58 * me) + ')');
            g.addColorStop(0.5, 'rgba(249, 190, 137, ' + (0.4 * me) + ')');
            g.addColorStop(1, 'rgba(230, 150, 100, 0)');
            ctx.beginPath();
            ctx.arc(M.x, M.y, 70, 0, Math.PI * 2);
            ctx.fillStyle = g;
            ctx.fill();
            // Кистозные пространства
            [[-17, -7, 7, 5, 0.4], [14, 9, 5, 4, -0.3], [-3, 23, 6, 4, 0.8], [27, -12, 4, 3, -0.7]].forEach(q => {
              ctx.beginPath();
              ctx.ellipse(M.x + q[0], M.y + q[1], q[2], q[3], q[4], 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(255, 237, 199, ' + (0.08 * me) + ')';
              ctx.fill();
              ctx.strokeStyle = 'rgba(255, 241, 210, ' + (0.2 * me) + ')';
              ctx.lineWidth = 1;
              ctx.stroke();
            });
            ctx.beginPath();
            ctx.arc(M.x, M.y, 38, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(255, 225, 180, ' + (0.24 * me) + ')';
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
        }

        if (htn) {
          const star = this._smooth(16, 20, this.t);
          if (star > 0.01) {
            for (let i = 0; i < 18; i++) {
              const a = i / 18 * Math.PI * 2 + 0.08;
              const rr = 34 + (i % 4) * 8;
              const xx = M.x + Math.cos(a) * rr, yy = M.y + Math.sin(a) * rr * 0.78;
              ctx.beginPath();
              ctx.arc(xx, yy, 1.2 + (i % 3) * 0.55, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(255, 243, 196, ' + (0.86 * star) + ')';
              ctx.fill();
              ctx.beginPath();
              ctx.moveTo(xx - Math.cos(a) * 3.5, yy - Math.sin(a) * 2.6);
              ctx.lineTo(xx + Math.cos(a) * 3.5, yy + Math.sin(a) * 2.6);
              ctx.strokeStyle = 'rgba(255, 239, 184, ' + (0.55 * star) + ')';
              ctx.lineWidth = 0.8;
              ctx.stroke();
            }
          }
        }

        // Фовеола
        if (crao) {
          const cherry = this._smooth(2, 5, this.t);
          const g = ctx.createRadialGradient(M.x, M.y, 1, M.x, M.y, 18);
          g.addColorStop(0, 'rgba(166, 12, 18, ' + (0.97 * cherry) + ')');
          g.addColorStop(0.45, 'rgba(206, 32, 34, ' + (0.92 * cherry) + ')');
          g.addColorStop(0.75, 'rgba(228, 72, 55, ' + (0.55 * cherry) + ')');
          g.addColorStop(1, 'rgba(184, 42, 32, 0)');
          ctx.beginPath();
          ctx.arc(M.x, M.y, 18, 0, Math.PI * 2);
          ctx.fillStyle = g;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(M.x, M.y, 7.5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(152, 10, 18, ' + (0.9 * cherry) + ')';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(M.x - 2, M.y - 2, 2.1, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 146, 120, ' + (0.45 * cherry) + ')';
          ctx.fill();
        } else {
          const edem = crvo || (dr && this.t > 8);
          if (edem) {
            // Фовеолярный рефлекс сглажен отёком
            ctx.beginPath();
            ctx.arc(M.x, M.y, 10, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(64, 18, 12, 0.3)';
            ctx.fill();
            ctx.beginPath();
            ctx.arc(M.x, M.y, 15, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(255, 222, 178, 0.28)';
            ctx.lineWidth = 1.6;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(M.x - 3, M.y - 3, 4.5, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255, 230, 195, 0.16)';
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.arc(M.x, M.y, 9.5, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(48, 14, 10, ' + (0.88 * (1 - 0.75 * dryAt)) + ')';
            ctx.fill();
            ctx.beginPath();
            ctx.arc(M.x - 2.2, M.y - 2.2, 2.1, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255, 214, 170, ' + (0.48 * (1 - 0.6 * dryAt)) + ')';
            ctx.fill();
          }
        }
      }

      _flameHeme(ctx, x, y, r, rot, alpha) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        const g = ctx.createRadialGradient(-r * 0.2, 0, 0.4, 0, 0, r * 1.3);
        g.addColorStop(0, 'rgba(147, 10, 21, ' + (0.96 * alpha) + ')');
        g.addColorStop(0.55, 'rgba(180, 24, 29, ' + (0.8 * alpha) + ')');
        g.addColorStop(1, 'rgba(120, 8, 18, 0)');
        ctx.beginPath();
        ctx.moveTo(-r * 1.35, r * 0.03);
        ctx.quadraticCurveTo(-r * 0.85, -r * 0.5, r * 0.05, -r * 0.5);
        ctx.quadraticCurveTo(r * 0.9, -r * 0.42, r * 1.35, -r * 0.14);
        ctx.quadraticCurveTo(r * 1.9, -r * 0.04, r * 2.35, 0);
        ctx.quadraticCurveTo(r * 1.5, r * 0.08, r * 1.05, r * 0.28);
        ctx.quadraticCurveTo(r * 0.15, r * 0.55, -r * 0.8, r * 0.43);
        ctx.quadraticCurveTo(-r * 1.2, r * 0.3, -r * 1.35, r * 0.03);
        ctx.fillStyle = g;
        ctx.fill();
        // Перистые волокна по ходу нервных пучков
        ctx.strokeStyle = 'rgba(143, 10, 23, ' + (0.52 * alpha) + ')';
        ctx.lineWidth = Math.max(0.55, r * 0.07);
        for (let i = -1; i <= 1; i += 2) {
          ctx.beginPath();
          ctx.moveTo(-r * 1.1, i * r * 0.22);
          ctx.quadraticCurveTo(-r * 0.1, i * r * 0.48, r * 1.7, i * r * 0.1);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(-r * 0.5, i * r * 0.3);
          ctx.quadraticCurveTo(r * 0.7, i * r * 0.62, r * 2.15, i * r * 0.05);
          ctx.stroke();
        }
        ctx.restore();
      }

      _cotton(ctx, x, y, r, alpha) {
        const g = ctx.createRadialGradient(x - r * 0.25, y - r * 0.25, 0.4, x, y, r);
        g.addColorStop(0, 'rgba(255, 252, 240, ' + (0.9 * alpha) + ')');
        g.addColorStop(0.55, 'rgba(246, 237, 218, ' + (0.6 * alpha) + ')');
        g.addColorStop(1, 'rgba(232, 218, 196, 0)');
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();
        // Пушистый край
        ctx.strokeStyle = 'rgba(255, 250, 238, ' + (0.18 * alpha) + ')';
        ctx.lineWidth = 1;
        for (let i = 0; i < 5; i++) {
          const a = i / 5 * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.48, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      _drusenSpot(ctx, x, y, r, alpha) {
        const g = ctx.createRadialGradient(x, y, 0.3, x, y, r);
        g.addColorStop(0, 'rgba(255, 243, 186, ' + (0.92 * alpha) + ')');
        g.addColorStop(0.7, 'rgba(230, 194, 102, ' + (0.7 * alpha) + ')');
        g.addColorStop(1, 'rgba(174, 128, 55, 0)');
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();
      }

      _neovasc(ctx, x, y, r, alpha, phase) {
        ctx.save();
        ctx.translate(x, y);
        // Фиброваскулярная ткань
        const halo = ctx.createRadialGradient(0, 0, 0.5, 0, 0, r * 2.1);
        halo.addColorStop(0, 'rgba(255, 214, 186, ' + (0.16 * alpha) + ')');
        halo.addColorStop(1, 'rgba(255, 200, 170, 0)');
        ctx.beginPath();
        ctx.arc(0, 0, r * 2.1, 0, Math.PI * 2);
        ctx.fillStyle = halo;
        ctx.fill();
        ctx.strokeStyle = 'rgba(222, 45, 45, ' + (0.86 * alpha) + ')';
        ctx.lineWidth = 1.4;
        for (let i = 0; i < 11; i++) {
          const a = phase + i / 11 * Math.PI * 2;
          const rr = r * (1.7 + 0.55 * Math.sin(this.time * 0.9 + i));
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(Math.cos(a) * rr * 0.5, Math.sin(a) * rr * 0.5, Math.cos(a + 0.55) * rr, Math.sin(a + 0.55) * rr);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(Math.cos(a + 0.55) * rr, Math.sin(a + 0.55) * rr, 0.9, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(248, 88, 76, ' + (0.8 * alpha) + ')';
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(244, 74, 70, ' + (0.72 * alpha) + ')';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 220, 190, ' + (0.55 * alpha) + ')';
        ctx.fill();
        // Точечные геморрагии у основания
        for (let i = 0; i < 3; i++) {
          const a = phase + i * 2.1;
          ctx.beginPath();
          ctx.arc(Math.cos(a) * r * 1.2, Math.sin(a) * r * 1.2, 1.1 + i * 0.4, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(128, 7, 18, ' + (0.8 * alpha) + ')';
          ctx.fill();
        }
        ctx.restore();
      }

      _drawSuperficialLesions(ctx) {
        this._ensureCache();
        const C = this._cache;
        const p = this.t / 20;
        const htn = this.disease === 'hypertension';
        const dr = this.disease === 'diabetes';
        const gl = this.disease === 'glaucoma';
        const crvo = this.disease === 'occlusion' && this.subtype === 'crvo';

        if (htn) {
          const gw = this._smooth(9, 17, this.t);
          if (gw > 0.01) {
            const spots = [[88, 92], [60, 60], [128, 50], [72, 112], [122, 100], [46, 26]];
            spots.forEach((q, si) => {
              ctx.beginPath();
              for (let k = 0; k <= 26; k++) {
                const th = k / 26 * Math.PI * 2.4;
                const rr = 1.5 + k * 0.42;
                const xx = q[0] + Math.cos(th + si) * rr;
                const yy = q[1] + Math.sin(th + si) * rr * 0.8;
                if (k === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
              }
              ctx.strokeStyle = 'rgba(104, 22, 28, ' + (0.62 * gw) + ')';
              ctx.lineWidth = 1.25;
              ctx.stroke();
              ctx.beginPath();
              ctx.arc(q[0], q[1], 1.2, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(132, 32, 34, ' + (0.7 * gw) + ')';
              ctx.fill();
            });
          }
          const a = this._smooth(13, 19, this.t);
          if (a > 0.01) {
            C.htnCotton.forEach(c => this._cotton(ctx, c.x, c.y, c.r, a * 0.85));
            C.htnHeme.forEach(h => this._flameHeme(ctx, h.x, h.y, h.r, h.rot, a * 0.9));
          }
        }

        if (dr) {
          const a1 = this._smooth(2, 7, this.t);
          if (a1 > 0.01) {
            C.drMicro.forEach(m => {
              ctx.beginPath();
              ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(164, 16, 24, ' + (0.82 * a1 * m.a) + ')';
              ctx.fill();
            });
            // Микроаневризмы в зоне маркера 1
            for (let i = 0; i < 16; i++) {
              const th = i * 2.399;
              const rr = 5 + Math.sqrt(i / 16) * 34;
              ctx.beginPath();
              ctx.arc(62 + Math.cos(th) * rr, 142 + Math.sin(th) * rr * 0.8, 0.9 + (i % 3) * 0.5, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(143, 10, 22, ' + (0.85 * a1) + ')';
              ctx.fill();
            }
          }
          const a2 = this._smooth(4, 13, this.t);
          if (a2 > 0.01) {
            C.drHeme.forEach(h => {
              ctx.beginPath();
              ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(150, 13, 23, ' + (0.62 * a2 * h.a) + ')';
              ctx.fill();
            });
          }
          const a3 = this._smooth(7, 14, this.t);
          if (a3 > 0.01) {
            C.drExud.forEach(e => {
              this._drusenSpot(ctx, e.x, e.y, e.r, a3);
              ctx.beginPath();
              ctx.arc(e.x, e.y, e.r * 1.65, 0, Math.PI * 2);
              ctx.strokeStyle = 'rgba(255, 226, 150, ' + (0.12 * a3) + ')';
              ctx.lineWidth = 0.8;
              ctx.stroke();
            });
            for (let i = 0; i < 18; i++) {
              const th = i / 18 * Math.PI * 2;
              const rr = 52 + (i % 4) * 3;
              this._drusenSpot(ctx, this.M.x + Math.cos(th) * rr, this.M.y + Math.sin(th) * rr * 0.76, 1.5 + (i % 3) * 0.7, a3 * 0.95);
            }
          }
          const a4 = this._smooth(13, 18, this.t);
          if (a4 > 0.01) {
            C.drCotton.forEach(c => this._cotton(ctx, c.x, c.y, c.r, a4 * 0.75));
            C.drIrma.forEach(im => {
              ctx.save();
              ctx.translate(im.x, im.y);
              ctx.rotate(im.rot);
              ctx.strokeStyle = 'rgba(154, 27, 35, ' + (0.55 * a4) + ')';
              ctx.lineWidth = 0.9;
              ctx.beginPath();
              ctx.arc(0, 0, im.r, 0.2, Math.PI * 1.7);
              ctx.stroke();
              ctx.beginPath();
              ctx.arc(im.r * 0.7, 0, im.r * 0.5, 0, Math.PI * 1.5);
              ctx.stroke();
              ctx.restore();
            });
            // ИРМА в зоне маркера 3
            [[-28, 220, 8], [-10, 204, 6], [-48, 232, 7], [-24, 198, 5]].forEach((q, qi) => {
              ctx.save();
              ctx.translate(q[0], q[1]);
              ctx.rotate(qi * 0.9);
              ctx.strokeStyle = 'rgba(132, 12, 26, ' + (0.9 * a4) + ')';
              ctx.lineWidth = 1.45;
              ctx.beginPath();
              ctx.arc(0, 0, q[2], 0.15, Math.PI * 1.75);
              ctx.stroke();
              ctx.beginPath();
              ctx.arc(q[2] * 0.65, 0, q[2] * 0.55, 0, Math.PI * 1.55);
              ctx.stroke();
              ctx.beginPath();
              ctx.arc(-q[2] * 0.45, q[2] * 0.25, q[2] * 0.35, 0, Math.PI * 1.4);
              ctx.stroke();
              ctx.restore();
            });
          }
          const a5 = this._smooth(17, 20, this.t);
          if (a5 > 0.01) {
            // Неоваскулярные «фронды» у ДЗН и вдоль аркад
            [[-62, -108, 14], [-46, -86, 9], [-78, -78, 7], [this.D.x - 30, this.D.y - 38, 10], [214, -150, 7], [214, 128, 7]].forEach((q, qi) => {
              this._neovasc(ctx, q[0], q[1], q[2], a5, qi * 0.8 + this.time * 0.02);
              ctx.beginPath();
              ctx.arc(q[0], q[1], q[2] * 1.45, 0, Math.PI * 2);
              ctx.strokeStyle = 'rgba(244, 63, 94, ' + (0.18 * a5) + ')';
              ctx.lineWidth = 1.2;
              ctx.stroke();
            });
            // Преретинальное кровоизлияние рядом с NVD
            this._flameHeme(ctx, -74, -124, 12, -1.1, a5);
            ctx.beginPath();
            ctx.arc(-52, -126, 7.5, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(116, 7, 18, ' + (0.82 * a5) + ')';
            ctx.fill();
            C.nv.forEach((n, i) => {
              if (Math.hypot(n.x - this.D.x, n.y - this.D.y) < 90 || i % 3 === 0) {
                this._neovasc(ctx, n.x, n.y, n.r, a5, n.a + this.time * 0.02);
              }
            });
          }
        }

        if (gl) {
          const a = this._smooth(11, 16, this.t);
          if (a > 0.01) {
            // Клиновидный дефект RNFL
            ctx.save();
            ctx.beginPath();
            ctx.arc(0, 0, this.R, 0, Math.PI * 2);
            ctx.clip();
            const g = ctx.createLinearGradient(this.D.x, this.D.y, -270, 0);
            g.addColorStop(0, 'rgba(36, 9, 6, ' + (0.64 * a) + ')');
            g.addColorStop(0.55, 'rgba(43, 12, 8, ' + (0.58 * a) + ')');
            g.addColorStop(0.9, 'rgba(52, 17, 11, ' + (0.38 * a) + ')');
            g.addColorStop(1, 'rgba(60, 22, 14, 0)');
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(this.D.x - 28, this.D.y - 12);
            ctx.bezierCurveTo(-170, -54, -240, -62, -286, -48);
            ctx.quadraticCurveTo(-276, 0, -286, 40);
            ctx.bezierCurveTo(-236, 46, -168, 52, this.D.x - 28, this.D.y + 16);
            ctx.closePath();
            ctx.fillStyle = g;
            ctx.fill();
            ctx.restore();
            ctx.beginPath();
            ctx.moveTo(this.D.x - 28, this.D.y - 12);
            ctx.bezierCurveTo(-170, -54, -240, -62, -286, -48);
            ctx.quadraticCurveTo(-276, 0, -286, 40);
            ctx.bezierCurveTo(-236, 46, -168, 52, this.D.x - 28, this.D.y + 16);
            ctx.closePath();
            ctx.strokeStyle = 'rgba(255, 216, 168, ' + (0.18 * a) + ')';
            ctx.lineWidth = 1.4;
            ctx.stroke();
            ctx.restore();
            // Кровоизлияние Дранса
            this._flameHeme(ctx, C.drance.x, C.drance.y, 9, C.drance.rot, a);
            ctx.beginPath();
            ctx.moveTo(C.drance.x - 7, C.drance.y - 2);
            ctx.lineTo(C.drance.x + 10, C.drance.y + 2);
            ctx.strokeStyle = 'rgba(112, 6, 16, ' + (0.9 * a) + ')';
            ctx.lineWidth = 3.2;
            ctx.stroke();
          }
        }

        if (crvo) {
          const a = this._smooth(2, 6, this.t);
          if (a > 0.01) {
            C.crvoHeme.forEach(h => this._flameHeme(ctx, h.x, h.y, h.r, h.rot, a * 0.92));
            // Крупные сливные пламевидные геморрагии у маркера 1 и вокруг диска
            [[-36, -54, 24], [-62, -30, 18], [-70, 16, 17], [-112, -70, 15], [-120, 34, 14], [30, -130, 13]].forEach((q, qi) => {
              this._flameHeme(ctx, q[0], q[1], q[2], qi * 0.7 - 0.4, a * 0.96);
              this._flameHeme(ctx, q[0] + 5, q[1] + 4, q[2] * 0.6, qi * 0.7 + 0.2, a * 0.8);
            });
          }
        }
      }

      _drawCRAOVeil(ctx) {
        const a = this._smooth(1.2, 4, this.t);
        if (a <= 0.01) return;
        // Диффузное молочно-белое пропитывание внутренних слоёв
        ctx.beginPath();
        ctx.arc(0, 0, this.R, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 242, 221, ' + (0.38 * a) + ')';
        ctx.fill();
        const g = ctx.createRadialGradient(-8, 22, 40, -8, 22, this.R * 0.98);
        g.addColorStop(0, 'rgba(255, 246, 228, ' + (0.26 * a) + ')');
        g.addColorStop(0.5, 'rgba(255, 239, 214, ' + (0.20 * a) + ')');
        g.addColorStop(0.85, 'rgba(255, 232, 202, ' + (0.10 * a) + ')');
        g.addColorStop(1, 'rgba(255, 226, 194, 0)');
        ctx.beginPath();
        ctx.arc(0, 0, this.R, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();
      }

      _drawSelectedZone(ctx, zoom) {
        if (!this.selected) return;
        const m = this.getMarkers().find(x => x.n === this.selected);
        if (!m) return;
        ctx.save();
        ctx.beginPath();
        ctx.arc(m.x, m.y, 58, 0, Math.PI * 2);
        const g = ctx.createRadialGradient(m.x, m.y, 4, m.x, m.y, 58);
        g.addColorStop(0, 'rgba(255, 239, 180, 0.24)');
        g.addColorStop(0.6, 'rgba(255, 214, 120, 0.11)');
        g.addColorStop(1, 'rgba(255, 200, 80, 0)');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.setLineDash([5 / Math.max(0.35, zoom), 5 / Math.max(0.35, zoom)]);
        ctx.lineWidth = 1.4 / Math.max(0.35, zoom);
        ctx.strokeStyle = 'rgba(255, 235, 170, 0.72)';
        ctx.stroke();
        ctx.restore();
      }

      _drawMarkers(ctx, zoom) {
        const s = 1 / Math.max(0.35, zoom);
        const markers = this.getMarkers();
        markers.forEach(m => {
          const a = this._markerAlpha(m);
          if (a < 0.015) return;
          const selected = this.selected === m.n;
          const hovered = this.hovered === m.n;
          const pulse = 1 + Math.sin(this.time * 3.1 + m.n) * 0.08;
          ctx.save();
          ctx.translate(m.x, m.y);
          ctx.scale(s, s);
          ctx.globalAlpha = 0.22 + 0.78 * a;

          // Мягкая пульсация
          const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, 34 * pulse);
          halo.addColorStop(0, 'rgba(255, 226, 140, 0.3)');
          halo.addColorStop(0.55, 'rgba(245, 158, 11, 0.12)');
          halo.addColorStop(1, 'rgba(245, 158, 11, 0)');
          ctx.beginPath();
          ctx.arc(0, 0, 34 * pulse, 0, Math.PI * 2);
          ctx.fillStyle = halo;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(0, 0, 17 + Math.sin(this.time * 2.6 + m.n) * 1.6, 0, Math.PI * 2);
          ctx.strokeStyle = selected ? 'rgba(255, 248, 210, 0.75)' : 'rgba(255, 226, 150, 0.35)';
          ctx.lineWidth = selected ? 2 : 1.2;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(0, 0, selected ? 14 : 13, 0, Math.PI * 2);
          ctx.fillStyle = selected ? 'rgba(245, 158, 11, 0.96)' : 'rgba(7, 12, 20, 0.88)';
          ctx.fill();
          ctx.strokeStyle = selected ? '#fff7d6' : 'rgba(255, 231, 166, 0.9)';
          ctx.lineWidth = 1.9;
          ctx.stroke();

          ctx.fillStyle = selected ? '#1c1206' : '#ffe9b0';
          ctx.font = '700 12px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(m.n), 0, 0.5);

          if (hovered && !selected) {
            const label = m.title;
            ctx.font = '600 10px Inter, sans-serif';
            const tw = Math.min(240, ctx.measureText(label).width + 18);
            const ty = -34;
            ctx.beginPath();
            ctx.roundRect(-tw / 2, ty - 17, tw, 22, 6);
            ctx.fillStyle = 'rgba(7, 12, 20, 0.92)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.fillStyle = '#fef3c7';
            ctx.textAlign = 'center';
            ctx.fillText(label.length > 34 ? label.slice(0, 33) + '…' : label, 0, ty - 5);
          }
          ctx.restore();
        });
      }

      getTheoryContent() {
        const rows = [
          '<h3 style="color:#fbbf24; margin-bottom:8px;">M7 · Офтальмоскопия и патологии глазного дна</h3>',
          '<p>Интерактивный плеер показывает, как пять разных механизмов повреждают одни и те же структуры заднего полюса: <strong>ДЗН</strong>, <strong>макулу</strong>, <strong>аркады</strong> и <strong>слой нервных волокон (RNFL)</strong>. Таймлайн идёт от 0 с (норма) до 20 с (выраженная патология).</p>',
          '<div style="display:grid; gap:7px; margin:10px 0;">',
          '<div style="padding:8px 9px; border-left:2px solid #f59e0b; background:rgba(245,158,11,.07);"><strong>1. Гипертония.</strong> Вазоконстрикция → артериолосклероз («медная/серебряная проволока») → срыв ауторегуляции. Мишени: АВ-перекрёсты (Салюс–Гунн), парамакулярные венулы (Гвист), RNFL, ДЗН.</div>',
          '<div style="padding:8px 9px; border-left:2px solid #22c55e; background:rgba(34,197,94,.07);"><strong>2. Сахарный диабет.</strong> Гибель перицитов → поломка ГРБ → макулярный отёк и твёрдые экссудаты → неперфузия/VEGF → неоваскуляризация. Мишени: капилляры, макула, средняя периферия, ДЗН/аркады.</div>',
          '<div style="padding:8px 9px; border-left:2px solid #10b981; background:rgba(16,185,129,.07);"><strong>3. Глаукома.</strong> Деформация решётчатой пластинки + ишемия аксонов → апоптоз. Мишени: нейроретинальный поясок, экскавация (Э/Д), RNFL (дефекты и кровоизлияние Дранса), перипапиллярная бета-зона.</div>',
          '<div style="padding:8px 9px; border-left:2px solid #eab308; background:rgba(234,179,8,.07);"><strong>4. ВМД.</strong> Дисфункция РПЭ → друзы в мембране Бруха → географическая атрофия (сухая) или VEGF/ХНВ с геморрагиями и фиброзом (влажная). Мишени: макула, РПЭ, Бруха, хориокапилляры.</div>',
          '<div style="padding:8px 9px; border-left:2px solid #38bdf8; background:rgba(56,189,248,.07);"><strong>5. Окклюзия.</strong> ЦВС: тромбоз → венозный застой, расширенные извитые вены и пламевидные геморрагии во всех квадрантах. ЦАС: эмбол → молочно-белый отёк внутренних слоёв, «бокс-кары», вишнёвая косточка.</div>',
          '</div>',
          '<p><strong>Три обязательных блока карточки очага:</strong> «Норма» — анатомия и функция; «При патологии» — механизм и причина; «Скорость и динамика» — когда появляется очаг и как быстро прогрессирует.</p>',
          '<p style="color:#94a3b8; font-size:10px;">Кнопка <strong>📊 Таблица</strong> открывает сводную таблицу анатомических мишеней. Клик по номеру очага ставит анимацию на паузу и подсвечивает зону; «Продолжить анимацию» возвращает плеер в движение.</p>'
        ];
        return rows.join('');
      }
    }


    // --- 8. ГЛАВНОЕ ПРИЛОЖЕНИЕ BIO-VISION ---
    class BioVisionApplication {
      constructor() {
        this.canvas = document.getElementById('render-canvas');
        this.ctx = this.canvas.getContext('2d');
        this.state = new BioStateManager();
        this.camera = new CameraEngine(this.canvas);
        this.onboarding = new OnboardingManager();

        // Focus & Fade Engine + плавающая карточка физиологии (Blur Reveal Card)
        this.focus = this.state.focus;
        this.physioCard = document.getElementById('physio-modal');
        this.currentPhysioKey = null;
        this.cardDrag = null;

        // 3D-инспектор органа (Three.js)
        this.viewer3d = null;
        this.viewer3dReady = false;
        // 3D-изоляция детали (мгновенный переход от клика по структуре)
        this.isolation = null;
        this.isoOpen = false;
        this._isoWired = false;

        this.lastTime = performance.now();
        this.rafId = null;        // id текущего requestAnimationFrame (для паузы)
        this._loopHidden = false; // вкладка браузера в фоне — цикл на паузе
        this._visBound = false;   // visibilitychange уже подписан
        this._overlayPaused = false; // главное меню/модальное окно перекрывает сцену
        this._loop = null;           // ссылка на цикл для ручного возобновления
        this.fpsHistory = [];
        this.fpsCounter = document.getElementById('fps-counter');
        this.dprCounter = document.getElementById('dpr-counter');
        this.deltaCounter = document.getElementById('frame-delta');

        this.initModules();
        this.initUI();
        this.initModule1Controls();
        this.initFocusUI();
        this.initCardDrag();
        this.handleResize();

        // Стартовая вкладка тоже должна сообщить о себе: data-module на <body>
        // (мобильные правила), заголовок панели и текст теории. Без клика по табу
        // событие module-changed не приходит, и CSS-состояние оставалось пустым.
        this.onModuleSwitched(this.state.currentModule);

        window.addEventListener('resize', () => this.handleResize());
        // Единственный ResizeObserver: следит за фактическим размером документа
        // (шапка/панели меняют высоту сцены без события window.resize)
        if (typeof ResizeObserver !== 'undefined') {
          this._ro = new ResizeObserver(() => this.handleResize());
          this._ro.observe(document.body);
        }
      }

      initModules() {
        this.state.registerModule('overview', new EyeballOverviewModule(this.state));
        this.state.registerModule('optics', new OpticsRefractionModule(this.state));
        this.state.registerModule('biochem', new PhototransductionModule(this.state));
        this.state.registerModule('retina', new RetinalNeurodynamicsModule(this.state));
        this.state.registerModule('pathways', new VisualPathwaysModule(this.state));
        this.state.registerModule('brain3d', new BrainModule(this.state));
        this.state.registerModule('practicum', new PracticumModule(this.state));
        this.state.registerModule('fundus', new FundusModule(this.state));

        this.state.subscribe((event, data) => {
          if (event === 'module-changed') {
            this.onModuleSwitched(data);
          }
        });
      }

      initUI() {
        const tabs = document.querySelectorAll('.tab-btn');
        tabs.forEach(tab => {
          tab.addEventListener('click', () => {
            const modId = tab.dataset.module;
            tabs.forEach(t => t.classList.toggle('active', t === tab));
            this.state.setModule(modId);
          });
        });

        const cards = document.querySelectorAll('.module-card');
        cards.forEach(card => {
          card.addEventListener('click', () => {
            const modId = card.dataset.selectModule;
            this.state.setModule(modId);
            this.closeMainMenu();
            this.syncTabButtons(modId);
          });
        });

        const menuModal = document.getElementById('main-menu-modal');
        [document.getElementById('btn-toggle-menu'), document.getElementById('btn-open-menu-logo')].forEach(b => {
          b.addEventListener('click', () => this.openMainMenu());
        });

        document.getElementById('btn-close-modal').addEventListener('click', () => this.closeMainMenu());
        document.getElementById('btn-enter-overview').addEventListener('click', () => {
          this.state.setModule('overview');
          this.closeMainMenu();
          this.syncTabButtons('overview');
        });

        document.getElementById('btn-quick-tour').addEventListener('click', () => {
          this.closeMainMenu();
          this.onboarding.start();
        });

        document.getElementById('btn-reset-view').addEventListener('click', () => this.camera.reset());
        document.getElementById('btn-start-tour').addEventListener('click', () => this.onboarding.start());

        const sidePanel = document.getElementById('side-panel');
        document.getElementById('btn-toggle-telemetry').addEventListener('click', () => {
          const wasCollapsed = sidePanel.classList.contains('collapsed');
          sidePanel.classList.toggle('collapsed');
          // На телефоне панель открывается свёрнутой шторкой — сцена остаётся видимой
          if (wasCollapsed && typeof collapseMobileSheet === 'function') {
            collapseMobileSheet('side-panel', 'btn-side-sheet', '▲ Развернуть теорию');
          }
        });
        document.getElementById('btn-close-side-panel').addEventListener('click', () => sidePanel.classList.add('collapsed'));

        const tabTeleBtn = document.getElementById('btn-tab-telemetry');
        const tabTheoBtn = document.getElementById('btn-tab-theory');
        const viewTele = document.getElementById('panel-view-telemetry');
        const viewTheo = document.getElementById('panel-view-theory');

        tabTeleBtn.addEventListener('click', () => {
          tabTeleBtn.classList.add('active'); tabTheoBtn.classList.remove('active');
          viewTele.style.display = 'block'; viewTheo.style.display = 'none';
        });

        tabTheoBtn.addEventListener('click', () => {
          tabTheoBtn.classList.add('active'); tabTeleBtn.classList.remove('active');
          viewTele.style.display = 'none'; viewTheo.style.display = 'block';
        });

        const sliderLux = document.getElementById('slider-lux');
        const labelLux = document.getElementById('label-lux');
        sliderLux.addEventListener('input', (e) => {
          const val = Number(e.target.value);
          this.state.telemetry.ambientLux = val;
          labelLux.textContent = `${val} lx`;
        });

        const sliderDist = document.getElementById('slider-dist');
        const labelDist = document.getElementById('label-dist');
        sliderDist.addEventListener('input', (e) => {
          const val = Number(e.target.value);
          this.state.telemetry.accommodationDist = val;
          labelDist.textContent = `${val.toFixed(2)} м`;

          // Синхронизируем положение объекта в Модуле 1
          const mod1 = this.state.modules.get('optics');
          if (mod1) {
            mod1.objectPos.setTarget(-180 - val * 200, mod1.objectPos.ty);
          }
        });

        // Закрытие карточки физиологии
        
        // Инициализация событий Модуля 2 (Фототрансдукция)
        const sliderFlux = document.getElementById('slider-photon-flux');
        const labelFlux = document.getElementById('label-photon-flux');
        if (sliderFlux && labelFlux) {
          sliderFlux.addEventListener('input', (e) => {
            const val = Number(e.target.value);
            const mod2 = this.state.modules.get('biochem');
            if (mod2) mod2.photonFluxTarget = val;
            labelFlux.textContent = val === 0 ? '0 lx (Темнота)' : `${val} lx`;
          });
        }

        const btnFlash = document.getElementById('btn-flash-photon');
        if (btnFlash) {
          btnFlash.addEventListener('click', () => {
            const mod2 = this.state.modules.get('biochem');
            if (mod2) mod2.triggerFlash();
          });
        }

        const btnDarkAdapt = document.getElementById('btn-dark-adapt');
        if (btnDarkAdapt) {
          btnDarkAdapt.addEventListener('click', () => {
            const mod2 = this.state.modules.get('biochem');
            if (mod2) mod2.triggerDarkAdaptation();
          });
        }

        const btnResetBiochem = document.getElementById('btn-reset-biochem');
        if (btnResetBiochem) {
          btnResetBiochem.addEventListener('click', () => {
            const mod2 = this.state.modules.get('biochem');
            if (mod2 && mod2.resetToDark) mod2.resetToDark();
          });
        }

        // Одиночный квант света — точечная изомеризация одного ретиналя
        const btnPhotonSingle = document.getElementById('btn-photon-single');
        if (btnPhotonSingle) {
          btnPhotonSingle.addEventListener('click', () => {
            const mod2 = this.state.modules.get('biochem');
            if (!mod2) return;
            mod2.flashTimer = Math.max(mod2.flashTimer || 0, 0.45);
            mod2.rhodopsinBleached = Math.min(1, (mod2.rhodopsinBleached || 0) + 0.04);
            const st = document.getElementById('text-phototrans-state');
            if (st) st.textContent = '1 hν ➔ изомеризация 11-цис-ретиналя ➔ R*';
          });
        }
        // Замедленная съёмка каскада
        const btnSlowMo = document.getElementById('btn-slowmo');
        if (btnSlowMo) {
          btnSlowMo.addEventListener('click', () => {
            const mod2 = this.state.modules.get('biochem');
            if (!mod2) return;
            mod2.slowMo = !mod2.slowMo;
            btnSlowMo.classList.toggle('active', mod2.slowMo);
            btnSlowMo.querySelector('span').textContent = mod2.slowMo ? '🐇 Обычная скорость' : '🐢 Slow-Mo каскада';
          });
        }

        // Инициализация событий Модуля 3 (Сетчатка & Цветовосприятие)
        const btnM3Layers = document.getElementById('btn-m3-tab-layers');
        const btnM3Rec = document.getElementById('btn-m3-tab-receptive');
        const btnM3Col = document.getElementById('btn-m3-tab-color');

        if (btnM3Layers && btnM3Rec && btnM3Col) {
          btnM3Layers.addEventListener('click', () => {
            const mod3 = this.state.modules.get('retina');
            if (mod3) mod3.switchSubMode('layers');
          });
          btnM3Rec.addEventListener('click', () => {
            const mod3 = this.state.modules.get('retina');
            if (mod3) mod3.switchSubMode('receptive');
          });
          btnM3Col.addEventListener('click', () => {
            const mod3 = this.state.modules.get('retina');
            if (mod3) mod3.switchSubMode('color');
          });
        }

        const btnOnOff = document.getElementById('btn-toggle-onoff');
        if (btnOnOff) {
          btnOnOff.addEventListener('click', () => {
            const mod3 = this.state.modules.get('retina');
            if (mod3) {
              mod3.isOnCenter = !mod3.isOnCenter;
              btnOnOff.textContent = mod3.isOnCenter ? 'ON-Центр' : 'OFF-Центр';
            }
          });
        }

        const sliderWl = document.getElementById('slider-wavelength');
        if (sliderWl) {
          sliderWl.addEventListener('input', (e) => {
            const val = Number(e.target.value);
            const mod3 = this.state.modules.get('retina');
            if (mod3) mod3.wavelength = val;
          });
        }

        
        // Инициализация кнопок презентационных PiP-виджетов (4:3 Expand/Collapse)
        const pipConfigs = [
          { btnId: 'btn-pip-retina', cardId: 'retina-preview-card', modId: 'optics' },
          { btnId: 'btn-pip-osc', cardId: 'module2-oscilloscope', modId: 'biochem' },
          { btnId: 'btn-pip-rf', cardId: 'module3-receptive-card', modId: 'retina' },
          { btnId: 'btn-pip-hubel', cardId: 'module4-hubel-card', modId: 'pathways' }
        ];

        pipConfigs.forEach(({ btnId, cardId, modId }) => {
          const btn = document.getElementById(btnId);
          const card = document.getElementById(cardId);
          if (btn && card) {
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              const isExp = card.classList.toggle('pip-expanded');
              btn.textContent = isExp ? '⤡' : '⤢';
              btn.title = isExp ? 'Свернуть окно' : 'Развернуть окно презентации (4:3)';
              if (this.state.tabStates[modId]) {
                this.state.tabStates[modId].pipExpanded = isExp;
              }
              // Развёрнутое окно меняет реальные размеры canvas: пересчитываем
              // буфер и перерисовываем проекцию на новой площади.
              if (cardId === 'retina-preview-card') {
                const optics = this.state.modules.get('optics');
                if (optics && typeof optics.renderRetinaWidgetView === 'function') {
                  const kick = () => optics.renderRetinaWidgetView();
                  requestAnimationFrame(kick);
                  setTimeout(kick, 180);
                  setTimeout(kick, 420);
                }
              }
            });
          }
        });

        // Инициализация событий Модуля 4 (Зрительные пути & V1-V5)
        const btnM4Pathways = document.getElementById('btn-m4-tab-pathways');
        const btnM4Hubel = document.getElementById('btn-m4-tab-hubel');
        const btnM4Streams = document.getElementById('btn-m4-tab-streams');

        if (btnM4Pathways && btnM4Hubel && btnM4Streams) {
          btnM4Pathways.addEventListener('click', () => {
            const mod4 = this.state.modules.get('pathways');
            if (mod4) mod4.switchSubMode('pathways');
          });
          btnM4Hubel.addEventListener('click', () => {
            const mod4 = this.state.modules.get('pathways');
            if (mod4) mod4.switchSubMode('hubel');
          });
          btnM4Streams.addEventListener('click', () => {
            const mod4 = this.state.modules.get('pathways');
            if (mod4) mod4.switchSubMode('streams');
          });
        }

        const sliderAngle = document.getElementById('slider-hubel-angle');
        if (sliderAngle) {
          sliderAngle.addEventListener('input', (e) => {
            const val = Number(e.target.value);
            const mod4 = this.state.modules.get('pathways');
            if (mod4) mod4.hubelAngle = val;
          });
        }

        const btnAutoRotate = document.getElementById('btn-hubel-autorotate');
        if (btnAutoRotate) {
          btnAutoRotate.addEventListener('click', () => {
            const mod4 = this.state.modules.get('pathways');
            if (mod4) {
              mod4.autoRotateHubel = !mod4.autoRotateHubel;
              btnAutoRotate.classList.toggle('active', mod4.autoRotateHubel);
            }
          });
        }

        const btnStimLeft = document.getElementById('btn-stim-left');
        const btnStimRight = document.getElementById('btn-stim-right');
        if (btnStimLeft && btnStimRight) {
          btnStimLeft.addEventListener('click', () => {
            const mod4 = this.state.modules.get('pathways');
            if (mod4) {
              mod4.leftStimulusActive = !mod4.leftStimulusActive;
              btnStimLeft.classList.toggle('active', mod4.leftStimulusActive);
            }
          });
          btnStimRight.addEventListener('click', () => {
            const mod4 = this.state.modules.get('pathways');
            if (mod4) {
              mod4.rightStimulusActive = !mod4.rightStimulusActive;
              btnStimRight.classList.toggle('active', mod4.rightStimulusActive);
            }
          });
        }

        document.getElementById('btn-close-physio').addEventListener('click', () => this.closePhysioCard());
        document.getElementById('physio-backdrop').addEventListener('click', () => this.closePhysioCard());

        // ===== M5: 3D МОЗГ & РЕФЛЕКСЫ — кнопки сценариев, стимулов и разреза =====
        const m5 = () => this.state.modules.get('brain3d');
        const btnM5Impulse = document.getElementById('btn-m5-scene-impulse');
        const btnM5Pupil = document.getElementById('btn-m5-scene-pupil');
        const btnM5Orient = document.getElementById('btn-m5-scene-orient');
        if (btnM5Impulse) btnM5Impulse.addEventListener('click', () => { const m = m5(); if (m) m.setScene('impulse'); });
        if (btnM5Pupil) btnM5Pupil.addEventListener('click', () => { const m = m5(); if (m) m.setScene('pupil'); });
        if (btnM5Orient) btnM5Orient.addEventListener('click', () => { const m = m5(); if (m) m.setScene('orient'); });

        const btnM5Left = document.getElementById('btn-m5-stim-left');
        const btnM5Right = document.getElementById('btn-m5-stim-right');
        if (btnM5Left) btnM5Left.addEventListener('click', () => { const m = m5(); if (m) m.triggerStimulus('left'); });
        if (btnM5Right) btnM5Right.addEventListener('click', () => { const m = m5(); if (m) m.triggerStimulus('right'); });

        const btnM5Spin = document.getElementById('btn-m5-autospin');
        if (btnM5Spin) btnM5Spin.addEventListener('click', () => { const m = m5(); if (m) m.toggleAutoSpin(); });
        const btnM5Reset = document.getElementById('btn-m5-reset');
        if (btnM5Reset) btnM5Reset.addEventListener('click', () => { const m = m5(); if (m) m.resetCamera(); });

        // Инструменты исследования коры: латеральная борозда и целая модель
        const btnM5Lat = document.getElementById('btn-m5-lateral');
        if (btnM5Lat) btnM5Lat.addEventListener('click', () => {
          const m = m5(); if (!m || !m.viewer) return;
          const on = m.viewer.toggleLateralSpread();
          btnM5Lat.classList.toggle('active', !!on);
          btnM5Lat.querySelector('span').textContent = on ? '↔ Свести борозду' : '↔ Раздвинуть латеральную борозду';
        });
        const btnM5Restore = document.getElementById('btn-m5-restore');
        if (btnM5Restore) btnM5Restore.addEventListener('click', () => {
          const m = m5(); if (!m || !m.viewer) return;
          m.viewer.restoreWhole();
          if (btnM5Lat) { btnM5Lat.classList.remove('active'); btnM5Lat.querySelector('span').textContent = '↔ Раздвинуть латеральную борозду'; }
          m.viewer.explodeTarget = 0;
          if (m.viewer.labelsBox) m.viewer.labelsBox.classList.remove('exploded');
          if (btnM5ExplodeAll) { btnM5ExplodeAll.classList.remove('active'); btnM5ExplodeAll.querySelector('span').textContent = '🧩 Разобрать мозг по частям'; }
        });
        const btnM5ExplodeAll = document.getElementById('btn-m5-explode-all');
        if (btnM5ExplodeAll) btnM5ExplodeAll.addEventListener('click', () => {
          const m = m5(); if (!m || !m.viewer) return;
          const on = m.viewer.toggleExplodeAll();
          btnM5ExplodeAll.classList.toggle('active', !!on);
          btnM5ExplodeAll.querySelector('span').textContent = on ? '🧲 Собрать мозг' : '🧩 Разобрать мозг по частям';
          const st = document.getElementById('text-m5-state');
          if (st) st.textContent = on ? 'Разборка: отделы разведены в горизонтальную полосу' : 'Готов к запуску импульса';
        });
        // Режим «выделить кору»: остаются только полушария
        const btnSoloCortex = document.getElementById('btn-m5-solo-cortex');
        if (btnSoloCortex) btnSoloCortex.addEventListener('click', () => {
          const m = m5(); if (!m || !m.viewer) return;
          const on = m.viewer.setSoloCortex(!m.viewer.soloCortex);
          btnSoloCortex.classList.toggle('active', !!on);
          btnSoloCortex.querySelector('span').textContent = on ? '🧠 Показать весь мозг' : '🧠 Выделить кору';
          if (on) m.viewer.setCortexOpacity(1.0);
          const st = document.getElementById('text-m5-state');
          if (st) st.textContent = on ? 'Режим коры: скрыты подкорковые структуры' : 'Готов к запуску импульса';
        });

        // Ползунок прозрачности коры полушарий (0–90%)
        const sliderM5Cortex = document.getElementById('slider-m5-cortex');
        const labelM5Cortex = document.getElementById('label-m5-cortex');
        if (sliderM5Cortex) sliderM5Cortex.addEventListener('input', () => {
          const m = m5(); const v = parseFloat(sliderM5Cortex.value) || 0;
          if (labelM5Cortex) labelM5Cortex.textContent = `Прозрачность коры ${v}%`;
          const inp = document.getElementById('slider-m5-cortex');
          if (inp) inp.setAttribute('aria-valuetext', String(v) + '%');
          if (m && m.viewer) m.viewer.setCortexOpacity(v / 100);
        });


        // Кнопка 3D-осмотра удалена: изоляция открывается прямым кликом по структуре

        this.updateTheoryText();
      }

      // ======================================================================
      // FOCUS & FADE ENGINE: изоляция органа с плавным затуханием остальных слоёв
      // ======================================================================
      initFocusUI() {
        const btnRestore = document.getElementById('btn-restore-layers');
        if (btnRestore) btnRestore.addEventListener('click', () => this.restoreAllLayers());

      }

      // Запуск изоляции: выбранный орган остаётся, остальные слои гаснут за 450 мс
      focusOrgan(organKey) {
        const mod = this.state.getCurrentModule();
        if (!mod || !mod.getLayers) return;
        const layers = mod.getLayers();
        if (!layers.length) return;
        // Слой-владелец органа: например, молекула rhodopsin живёт в слое 'discs'
        let keep = layers.includes(organKey) ? organKey : null;
        if (!keep && mod.getFocusLayer) keep = mod.getFocusLayer(organKey);
        if (!keep || !layers.includes(keep)) keep = layers[layers.length - 1];
        this.state.focus.focusOn(keep, layers);
        // Плавное центрирование и масштабирование выбранного органа
        if (mod.getFocusCenter) {
          const c = mod.getFocusCenter(keep);
          const zoom = 1.85;
          this.camera.targetZoom = zoom;
          this.camera.targetPan.x = -c.x * zoom;
          this.camera.targetPan.y = -c.y * zoom;
        }
        const hud = document.getElementById('focus-hud');
        if (hud) hud.classList.add('visible');
      }

      // Кнопка «↺ Вернуть все слои»: послойное проявление с задержкой 60 мс
      restoreAllLayers() {
        const mod = this.state.getCurrentModule();
        if (!mod || !mod.getLayers) return;
        this.state.focus.restore(mod.getLayers());
        this.camera.reset();
        const hud = document.getElementById('focus-hud');
        if (hud) hud.classList.remove('visible');
      }

      // Восстановление фокуса при возврате во вкладку (изоляция вкладок)
      restoreFocusState(ts) {
        const mod = this.state.getCurrentModule();
        const hud = document.getElementById('focus-hud');
        if (!mod || !mod.getLayers) { if (hud) hud.classList.remove('visible'); return; }
        const layers = mod.getLayers();
        if (ts && ts.focusOrgan) {
          this.state.focus.jumpTo(ts.focusOrgan, layers);
          if (hud) hud.classList.add('visible');
        } else {
          this.state.focus.jumpTo(null, layers);
          if (hud) hud.classList.remove('visible');
        }
      }

      // ======================================================================
      // ПЛАВАЮЩАЯ ПЕРЕТАСКИВАЕМАЯ КАРТОЧКА (Blur Reveal Card)
      // ======================================================================
      initCardDrag() {
        const card = this.physioCard;
        if (!card) return;
        const handle = card.querySelector('.physio-modal-top');
        if (!handle) return;

        const clampPos = (x, y) => {
          const m = 12; // безопасный отступ от краёв viewport
          const w = card.offsetWidth, h = card.offsetHeight;
          return {
            x: Math.max(m, Math.min(window.innerWidth - w - m, x)),
            y: Math.max(m, Math.min(window.innerHeight - h - m, y))
          };
        };

        const onMove = (e) => {
          if (!this.cardDrag) return;
          const cx = e.touches ? e.touches[0].clientX : e.clientX;
          const cy = e.touches ? e.touches[0].clientY : e.clientY;
          const p = clampPos(cx - this.cardDrag.dx, cy - this.cardDrag.dy);
          card.style.left = p.x + 'px';
          card.style.top = p.y + 'px';
          card.style.transform = 'none';
          e.preventDefault();
        };
        const onUp = () => {
          if (!this.cardDrag) return;
          this.cardDrag = null;
          // Позиция сохраняется в состоянии текущей вкладки
          const ts = this.state.tabStates[this.state.currentModule];
          if (ts) ts.cardPos = { x: parseFloat(card.style.left), y: parseFloat(card.style.top) };
        };

        const onDown = (e) => {
          if (e.target.closest('.close-menu-btn')) return;
          const rect = card.getBoundingClientRect();
          const cx = e.touches ? e.touches[0].clientX : e.clientX;
          const cy = e.touches ? e.touches[0].clientY : e.clientY;
          this.cardDrag = { dx: cx - rect.left, dy: cy - rect.top };
          card.style.left = rect.left + 'px';
          card.style.top = rect.top + 'px';
          card.style.transform = 'none';
          e.preventDefault();
        };

        handle.addEventListener('mousedown', onDown);
        handle.addEventListener('touchstart', onDown, { passive: false });
        window.addEventListener('mousemove', onMove);
        window.addEventListener('touchmove', onMove, { passive: false });
        window.addEventListener('mouseup', onUp);
        window.addEventListener('touchend', onUp);
      }

      // Восстановление карточки при возврате во вкладку
      restorePhysioCardState(ts) {
        if (!this.physioCard) return;
        if (ts && ts.cardVisible && ts.selectedOrgan) {
          if (ts.cardPos) {
            this.physioCard.style.left = ts.cardPos.x + 'px';
            this.physioCard.style.top = ts.cardPos.y + 'px';
            this.physioCard.style.transform = 'none';
          }
          this.openPhysioCard(ts.selectedOrgan, true);
        } else {
          this.closePhysioCard(true);
        }
      }

      // ======================================================================
      // 3D-ИНСПЕКТОР ОРГАНА (Three.js: вращение, зум, разрез с подписями)
      // ======================================================================
      // ======================================================================
      // 3D-ИЗОЛЯЦИЯ ДЕТАЛИ: прямой переход от клика по структуре к её 3D-модели
      // Карточка физиологии — слева (Blur Reveal), остальные структуры затухают,
      // остаётся деталь с высокой детализацией и студийным освещением.
      // ======================================================================
      openIsolation(organKey) {
        if (!organKey) return;
        const stage = document.getElementById('iso3d-stage');
        const canvas = document.getElementById('iso3d-canvas');
        const labels = document.getElementById('iso3d-labels');
        const leaders = document.getElementById('iso3d-leaders');
        if (organKey === 'light_source' || typeof THREE === 'undefined' || !stage || !canvas) {
          // Источник света / CDN недоступен — режим без 3D (прежняя карточка)
          this.openPhysioCard(organKey);
          return;
        }
        if (!this.isolation) {
          this.isolation = new IsolationViewer3D(canvas, labels, leaders);
          this.isolation.initControls();
        }
        // Карточка физиологии на телефоне — свёрнутая нижняя шторка
        if (typeof collapseMobileSheet === 'function') {
          collapseMobileSheet('physio-modal', 'btn-physio-sheet', '▲ Текст и данные');
        }
        // Окно с описанием слева — Blur Reveal, без промежуточной кнопки «3D»
        this.isoOpen = true;
        this.openPhysioCard(organKey);
        const title = document.getElementById('physio-organ-title');
        const latin = document.getElementById('physio-organ-latin');
        const tEl = document.getElementById('iso3d-title');
        const sEl = document.getElementById('iso3d-sub');
        if (tEl && title) tEl.textContent = title.textContent;
        if (sEl && latin) sEl.textContent = latin.textContent;
        this.isolation.open(organKey);
        this.initIsolationControls();
        this.isoOpen = true;
        // 2D-канвас полностью скрываем: его лучи и подписи не просвечивают сквозь 3D-изолятор
        const base = document.getElementById('render-canvas');
        if (base) base.style.visibility = 'hidden';
        stage.classList.add('active');
        stage.classList.remove('fading');
        // Пересчёт после показа stage: до этого canvas ещё имеет размеры
        // из HTML-атрибутов (1200×800) и камера получает неверный aspect.
        if (this.isolation) this.isolation.resize();
      }

      closeIsolation(skipCard) {
        const stage = document.getElementById('iso3d-stage');
        this.isoOpen = false;
        if (this.isolation) this.isolation.close();
        if (stage) {
          stage.classList.add('fading');
          setTimeout(() => {
            stage.classList.remove('active', 'fading');
            const base = document.getElementById('render-canvas');
            if (base) base.style.visibility = '';
          }, 380);
        }
        if (!skipCard) this.closePhysioCard();
        // «Вернуться ко всей системе»: послойное проявление 2D-слоёв или 3D-сцены M5
        this.restoreAllLayers();
        // Возврат к целой модели: прозрачность коры сохраняет выбор пользователя
        const m5mod = this.state.getCurrentModule ? this.state.getCurrentModule() : null;
        if (m5mod && m5mod.viewer && m5mod.viewer.restoreWhole) m5mod.viewer.restoreWhole();
      }

      initIsolationControls() {
        if (this._isoWired) return;
        this._isoWired = true;
        this.initPhysioCardDrag();
        // Свернуть/развернуть левую карточку физиологии — полный обзор 3D-разборки
        const btnMinPhysio = document.getElementById('btn-minimize-physio');
        if (btnMinPhysio) {
          btnMinPhysio.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const card = document.getElementById('physio-modal');
            if (!card) return;
            const on = card.classList.toggle('minimized');
            btnMinPhysio.textContent = on ? '▢' : '—';
            btnMinPhysio.title = on ? 'Развернуть карточку' : 'Свернуть карточку до заголовка';
          });
        }
        const btnExp = document.getElementById('iso-btn-explode');
        const btnBack = document.getElementById('iso-btn-back');
        if (btnExp) btnExp.addEventListener('click', () => {
          if (!this.isolation) return;
          const on = this.isolation.toggleExplode();
          btnExp.classList.toggle('active', on);
          btnExp.querySelector('span').textContent = on ? '🧲 Собрать обратно' : '🧩 Разобрать по частям';
        });
        if (btnBack) btnBack.addEventListener('click', () => this.closeIsolation());
        window.addEventListener('keydown', (e) => {
          if (e.key === 'Escape' && this.isoOpen) this.closeIsolation();
        });
      }

      // Перетаскивание окна физиологии за верхнюю панель (Blur Reveal Card)
      initPhysioCardDrag() {
        if (this._cardDragWired) return;
        this._cardDragWired = true;
        const card = document.getElementById('physio-modal');
        const handle = card ? card.querySelector('.physio-modal-top') : null;
        if (!card || !handle) return;
        let sx = 0, sy = 0, ox = 0, oy = 0, dragging = false;
        const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
        handle.addEventListener('pointerdown', (e) => {
          if (e.target.closest('button')) return; // кнопка ✕ — не перетаскивание
          dragging = true;
          const r = card.getBoundingClientRect();
          card.style.transition = 'none';
          card.style.left = r.left + 'px';
          card.style.top = r.top + 'px';
          card.style.right = 'auto';
          card.style.bottom = 'auto';
          sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
          try { handle.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
          e.preventDefault();
        });
        handle.addEventListener('pointermove', (e) => {
          if (!dragging) return;
          const w = card.offsetWidth, h = card.offsetHeight;
          const nx = clamp(ox + (e.clientX - sx), 8, Math.max(8, window.innerWidth - w - 8));
          const ny = clamp(oy + (e.clientY - sy), 8, Math.max(8, window.innerHeight - h - 8));
          card.style.left = nx + 'px';
          card.style.top = ny + 'px';
        });
        const up = () => {
          if (!dragging) return;
          dragging = false;
          card.style.transition = '';
        };
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', up);
      }

      initModule1Controls() {
        const btnAuto = document.getElementById('btn-mode-auto');
        const btnManual = document.getElementById('btn-mode-manual');
        const groupManual = document.getElementById('group-manual-ciliary');
        const sliderManual = document.getElementById('slider-manual-ciliary');
        const valManual = document.getElementById('val-manual-ciliary');

        btnAuto.addEventListener('click', () => {
          btnAuto.classList.add('active');
          btnManual.classList.remove('active');
          this.state.telemetry.isAutoAccommodation = true;
          groupManual.style.opacity = '0.4';
          groupManual.style.pointerEvents = 'none';
        });

        btnManual.addEventListener('click', () => {
          btnManual.classList.add('active');
          btnAuto.classList.remove('active');
          this.state.telemetry.isAutoAccommodation = false;
          groupManual.style.opacity = '1';
          groupManual.style.pointerEvents = 'auto';
        });

        sliderManual.addEventListener('input', (e) => {
          const val = Number(e.target.value);
          this.state.telemetry.manualCiliaryTension = val / 100;
          valManual.textContent = `${val}%`;
        });

        const btnCandle = document.getElementById('btn-obj-candle');
        const btnArrow = document.getElementById('btn-obj-arrow');

        btnCandle.addEventListener('click', () => {
          btnCandle.classList.add('active');
          btnArrow.classList.remove('active');
          const mod1 = this.state.modules.get('optics');
          if (mod1) mod1.objectType = 'candle';
        });

        btnArrow.addEventListener('click', () => {
          btnArrow.classList.add('active');
          btnCandle.classList.remove('active');
          const mod1 = this.state.modules.get('optics');
          if (mod1) mod1.objectType = 'arrow';
        });
      }

      openPhysioCard(organKey, silent) {
        const data = {
          chiasma: {
            title: 'Зрительный перекрёст (Chiasma opticum)',
            latin: 'Chiasma opticum • Decussatio semidecussata',
            diopters: 'Полуперекрёст 53% волокон',
            n: 'Перекрёст носовых аксонов',
            innerv: 'II пара черепных нервов',
            biomech: 'Формирование бинокулярного стереозрения',
            text: `
              <p><strong>Хиазма</strong> — ключевой анатомический узел перераспределения зрительных потоков. Волокна от носовых половин сетчатки перекрещиваются, а от височных идут прямо (ипсилатерально).</p>
              <p><strong>Физиологическая роль:</strong> Полное сведение зрительной информации от левого поля зрения обоих глаз в правое полушарие головного мозга, а от правого поля — в левое. Это закладывает основу бинокулярного слияния (фузии) и глубинного стереоскопического зрения.</p>
            `,
            badges: ['Декуссация', 'Бинокулярность', 'Стереопсис', 'Поля зрения']
          },
          lgn: {
            title: 'Латеральное коленчатое тело (ЛКТ / CGL)',
            latin: 'Corpus geniculatum laterale thalami',
            diopters: 'Таламическое реле',
            n: '6 клеточных слоев',
            innerv: 'Тракты зрительной коры',
            biomech: 'Таламическая селекция сигналов',
            text: `
              <p><strong>ЛКТ</strong> — главное таламическое ядро зрительного анализатора. Состоит из 6 строго ламинированных слоёв:</p>
              <ul>
                <li><strong>Магноцеллюлярные (слои 1–2):</strong> крупные нейроны с высокой скоростью проведения. Анализируют движение, мерцание и пространственное положение.</li>
                <li><strong>Парвоцеллюлярные (слои 3–6):</strong> мелкие нейроны с высокой плотностью. Анализируют тонкие детали формы, контраст и цвет.</li>
              </ul>
              <p><strong>Кортико-таламическая модуляция:</strong> ЛКТ получает массивные обратные проекции из коры V1, регулирующие порог внимания и фильтрацию сенсорного шума.</p>
            `,
            badges: ['Таламус', 'Магноцеллюлярный', 'Парвоцеллюлярный', '6 слоев']
          },
          colliculi: {
            title: 'Верхние холмики (Colliculi superiores)',
            latin: 'Colliculi superiores tecti mesencephali',
            diopters: 'Подкорковый зрительный центр',
            n: 'Ретинотектальный тракт',
            innerv: 'Тектоспинальный тракт',
            biomech: 'Генерация саккад и ориентировочных рефлексов',
            text: `
              <p><strong>Верхние холмики крыши среднего мозга</strong> получают прямые коллатерали аксонов ганглиозных клеток сетчатки мимо ЛКТ.</p>
              <p><strong>Физиологическая роль:</strong> Координация безусловных ориентировочных рефлексов «что такое?» (поворот глаз и головы к внезапному стимулу) и генерация быстрых саккадических движений глаз совместно с лобным глазным полем (FEF).</p>
            `,
            badges: ['Ретинотектальный', 'Саккады', 'Ориентировочный рефлекс', 'Средний мозг']
          },
          v1: {
            title: 'Первичная зрительная кора (V1 / Поле 17)',
            latin: 'Cortex visualis primarius • Area striata',
            diopters: 'Ретинокардинальный процессор',
            n: 'Поле 17 Бродмана',
            innerv: 'Пучок Грациоле (Петля Мейера)',
            biomech: 'Колоночная организация Хьюбела-Визела',
            text: `
              <p><strong>Стриарная кора V1</strong> расположена вдоль шпорной борозды (Sulcus calcarinus) затылочной доли. Организована в модульные функциональные <em>гиперколонки</em>:</p>
              <ul>
                <li><strong>Простые клетки (Simple cells):</strong> вытянутые рецептивные поля с параллельными зонами возбуждения и торможения; детектируют ориентацию отрезков и краев.</li>
                <li><strong>Сложные клетки (Complex cells):</strong> инвариантны к позиции, детектируют ориентированное движение.</li>
                <li><strong>Блобы цитохромоксидазы:</strong> цилиндрические скопления нейронов для цветового анализа.</li>
              </ul>
            `,
            badges: ['Хьюбел & Визель', 'Гиперколонка', 'Поле 17', 'Детекция контуров']
          },
          dorsal: {
            title: 'Дорсальный поток («Где?» / «Where?»)',
            latin: 'Tractus occipito-parietalis dorsalis',
            diopters: 'Магноцеллюлярный вход',
            n: 'V1 ➔ V2 ➔ V3 ➔ V5/MT ➔ Теменная кора',
            innerv: 'Ассоциативная теменная кора',
            biomech: 'Пространственная локализация и зрительно-моторный контроль',
            text: `
              <p><strong>Дорсальный поток («Где?» / «Как действовать?»)</strong> направлен от V1 через область V5/MT в заднюю теменную кору.</p>
              <p><strong>Физиологическая функция:</strong> Обработка параметров движения объектов, скорости, направления и оптического потока. Обеспечивает пространственную навигацию и управление моторными актами (дотягивание и захват предметов рукой).</p>
            `,
            badges: ['Тракт «Где?»', 'V5 / MT', 'Движение', 'Теменная кора']
          },
          ventral: {
            title: 'Вентральный поток («Что?» / «What?»)',
            latin: 'Tractus occipito-temporalis ventralis',
            diopters: 'Парвоцеллюлярный вход',
            n: 'V1 ➔ V2 ➔ V4 ➔ IT (Нижневисочная)',
            innerv: 'Нижневисочная кора (Area IT)',
            biomech: 'Распознавание формы, лиц и цветовая константность',
            text: `
              <p><strong>Вентральный поток («Что?»)</strong> направлен от V1 через V4 в нижневисочную кору (IT).</p>
              <p><strong>Физиологическая функция:</strong> Высокоуровневая обработка цвета, сложной геометрической формы и инвариантное распознавание объектов, письменных знаков и лиц (веретенообразная извилина / FFA).</p>
            `,
            badges: ['Тракт «Что?»', 'V4 & Area IT', 'Цвет и форма', 'Нижневисочная кора']
          },
          rhodopsin: {
            title: 'Родопсин & 11-цис-ретиналь',
            latin: 'Rhodopsinum • Opsin + 11-cis-retinal',
            diopters: 'λ_max = 500 нм',
            n: 'Пигмент палочек',
            innerv: 'Фоторецептор сетчатки',
            biomech: 'Сверхбыстрая фотоизомеризация (<200 фс)',
            text: `
              <p><strong>Родопсин</strong> — трансмембранный рецептор (GPCR), состоящий из белка опсина и ковалентно связанного через основание Шиффа хромофора <em>11-цис-ретиналя</em> (альдегид витамина А).</p>
              <p><strong>Фотохимия:</strong> Поглощение кванта света (hν) приводит к сверхбыстрой изомеризации 11-цис-ретиналя в all-транс-ретиналь. Молекула распрямляется, вызывая конформационный сдвиг и образование метародопсина II (R*).</p>
            `,
            badges: ['GPCR', '11-cis-retinal', 'Metarhodopsin II', 'Витамин A']
          },
          transducin: {
            title: 'Трансдуцин (G_t белок)',
            latin: 'G-protein transducinum (αβγ)',
            diopters: 'Усиление 1:500',
            n: 'Периферический белок',
            innerv: 'GTP-связывающий белок',
            biomech: 'Диссоциация Gα-GTP',
            text: `
              <p><strong>Трансдуцин</strong> — гетеротримерный G-белок фоторецепторов. При взаимодействии с метародопсином II молекула GDP на α-субъединице замещается на GTP.</p>
              <p>Субъединица G_tα-GTP отделяется от βγ-комплекса и диффундирует по мембране к фосфодиэстеразе (ФДЭ6), устраняя её ингибирование.</p>
            `,
            badges: ['Gt-alpha', 'GTPase', 'Каскад усиления', 'Сигнальный путь']
          },
          pde6: {
            title: 'Фосфодиэстераза-6 (ФДЭ6 / PDE6)',
            latin: 'cGMP-phosphodiesterasum 6',
            diopters: 'Скорость 2000 цГМФ/с',
            n: 'Фермент гидролиза',
            innerv: 'Эффектор каскада',
            biomech: 'Расщепление цГМФ ➔ 5\'-ГМФ',
            text: `
              <p><strong>ФДЭ6</strong> — ключевой эффекторный фермент наружного сегмента. Состоит из каталитических субъединиц αβ и двух ингибиторных γ-субъединиц.</p>
              <p>Связывание G_tα-GTP с γ-субъединицей высвобождает каталитический центр, который с огромной скоростью гидролизует цГМФ до неактивного 5\'-ГМФ, снижая концентрацию цГМФ в цитозоле.</p>
            `,
            badges: ['Гидролиз цГМФ', '5\'-GMP', 'Эффектор', 'Фосфодиэстераза']
          },
          cng: {
            title: 'CNG-катионный канал',
            latin: 'Cyclic nucleotide-gated cation channel',
            diopters: 'Темновой ток (-35 пА)',
            n: 'Ионный канал Na+/Ca2+',
            innerv: 'Плазматическая мембрана',
            biomech: 'Кооперативное связывание cGMP',
            text: `
              <p><strong>CNG-каналы</strong> удерживаются в открытом состоянии кооперативным связыванием 3–4 молекул цГМФ. В темноте обеспечивают постоянный входящий темновой ток Na⁺ и Ca²⁺, удерживая клетку деполяризованной (-40 мВ).</p>
              <p>При падении уровня цГМФ каналы закрываются, ток прекращается, и клетка гиперполяризуется до -75 мВ.</p>
            `,
            badges: ['Темновой ток', 'Кооперативность Хилла', 'Гиперполяризация', 'Ионная пора']
          },
          synapse: {
            title: 'Ленточный синапс фоторецептора',
            latin: 'Junctio neuromuscularis / Synapsis ribbon',
            diopters: 'Тоническая передача',
            n: 'Сферола / Ножка',
            innerv: 'Синапс с биполярами',
            biomech: 'Экзоцитоз глутамата',
            text: `
              <p>В темноте деполяризованное состояние (-40 мВ) держит открытыми потенциалзависимые Ca²⁺ каналы синапса, вызывая постоянный выброс глутамата.</p>
              <p>Световая гиперполяризация (-75 мВ) закрывает Ca²⁺ каналы и <strong>останавливает выброс глутамата</strong>. Таким образом, свет кодируется как торможение выброса медиатора!</p>
            `,
            badges: ['Ленточный синапс', 'Глутамат', 'Инвертированный сигнал', 'Кальциевые каналы']
          },
          cornea: {
            title: 'Роговица (Cornea)',
            latin: 'Tunica fibrosa oculi • Pars anterior',
            diopters: '+43.05 D',
            n: '1.376',
            innerv: 'N. ophthalmicus (CN V₁)',
            biomech: 'Фиксированный радиус R=7.7 мм',
            text: `
              <p><strong>Роговица</strong> — главная оптическая линза глаза, на долю которой приходится более 70% всей его преломляющей силы (~43 D). Она абсолютно прозрачна благодаря строгой параллельной организации коллагеновых ламелл стромы и постоянному откачиванию воды эндотелиальным насосом (Na⁺/K⁺-АТФаза).</p>
              <p><strong>Иннервация:</strong> Чрезвычайно богата чувствительными окончаниями N. ophthalmicus (первая ветвь тройничного нерва). Обеспечивает защитный роговичный рефлекс смыкания век при малейшем прикосновении.</p>
              <p><strong>Оптическое значение:</strong> Сферичность роговицы определяет равномерность преломления лучей по всей апертуре; радиус кривизны передней поверхности (≈ 7.8 мм) вносит основной вклад в рефракцию.</p>
            `,
            badges: ['Преломление 70%', 'Аваскулярна', 'Роговичный рефлекс', 'Закон Снеллиуса']
          },
          lens: {
            title: 'Хрусталик (Lens crystallina)',
            latin: 'Lens biconvexa elastica',
            diopters: '+19.1 D ➔ +33.0 D',
            n: '1.386 ➔ 1.406 (Градиент)',
            innerv: 'Аваскулярен, без нервов',
            biomech: 'Эластичная деформация',
            text: `
              <p><strong>Хрусталик</strong> — адаптивная двояковыпуклая линза с градиентным распределением показателя преломления (от 1.386 в коре до 1.406 в ядре), что устраняет сферические аберрации.</p>
              <p><strong>Биомеханика аккомодации:</strong> Капсула хрусталика обладает высокой упругостью. В молодом возрасте диапазон аккомодации составляет до 14 D (фокусировка от 10 см до бесконечности).</p>
              <p><strong>Эластичность и биофизика:</strong> Эластичность капсулы и прозрачность волокон хрусталика определяют диапазон аккомодации; с возрастом модуль упругости ядра повышается, что смещает точку ближайшего ясного зрения дальше от глаза.</p>
            `,
            badges: ['Аккомодация Гельмгольца', 'Кристаллины α,β,γ', 'Эластичность капсулы', 'Градиентная оптика']
          },
          ciliary: {
            title: 'Цилиарное тело (Corpus ciliare)',
            latin: 'Musculus ciliaris & Processus ciliares',
            diopters: 'Регулятор 19–33 D',
            n: '1.336 (Влага)',
            innerv: 'N. oculomotorius (CN III, Парасимп.)',
            biomech: 'Кольцевое сужение / Сфинктер',
            text: `
              <p><strong>Ресничная мышца</strong> содержит гладкомышечные пучки: меридиональные (Брюкке), радиальные (Иванова) и циркулярные (Мюллера).</p>
              <p><strong>Иннервация:</strong> Парасимпатические волокна идут от добавочного ядра глазодвигательного нерва (ядро Якубовича / Эдингера–Вестфаля, CN III) через ресничный ганглий.</p>
              <p><strong>Механизм аккомодации:</strong> При сокращении ресничной мышцы диаметр кольца уменьшается, цинновы связки расслабляются, и хрусталик округляется.</p>
              <p><strong>Секреция:</strong> Ресничные отростки продуцируют внутриглазную жидкость (2.0–2.5 мкл/мин), питающую роговицу и хрусталик.</p>
            `,
            badges: ['Ядро Эдингера-Вестфаля', 'Мышца Мюллера', 'Связки Цинна', 'Продукция камерной влаги']
          },
          iris: {
            title: 'Радужная оболочка (Iris)',
            latin: 'Pars iridica uveae',
            diopters: 'Апертура (1.8–7.5 мм)',
            n: 'Светонепроницаема',
            innerv: 'CN III (Сфинктер) / Симпатика (Дилататор)',
            biomech: 'Диафрагма зрачка',
            text: `
              <p><strong>Радужка</strong> выполняет функцию диафрагмы зрительной системы. Два мышцы-антагониста:</p>
              <ul>
                <li><strong>M. sphincter pupillae:</strong> кольцевая мышца, сужает зрачок (миоз). Иннервируется парасимпатикой CN III.</li>
                <li><strong>M. dilatator pupillae:</strong> радиальная мышца, расширяет зрачок (мидриаз). Иннервируется симпатическими волокнами от шейного узла.</li>
              </ul>
              <p><strong>Оптическая функция:</strong> При ярком свете сужение зрачка экранирует краевые лучи, уменьшая хроматические и сферические аберрации и увеличивая глубину резкости (pinhole effect).</p>
            `,
            badges: ['Зрачковый рефлекс', 'Миоз & Мидриаз', 'Глубина резкости', 'Меланоциты']
          },
          retina: {
            title: 'Сетчатка (Retina)',
            latin: 'Stratum nervosum retinae',
            diopters: 'Фокальная плоскость',
            n: '1.336 (Среда)',
            innerv: 'N. opticus (CN II)',
            biomech: '10 слоев нейросенсорной ткани',
            text: `
              <p><strong>Сетчатка</strong> — вынесенная на периферию часть центральной нервной системы. Содержит около 120 млн палочек (скотопическое сумеречное зрение) и 6–7 млн колбочек (фотопическое цветное зрение).</p>
              <p><strong>Fovea centralis:</strong> Центральная ямка жёлтого пятна (диаметр ~1.5 мм), состоящая исключительно из плотно упакованных колбочек. Обеспечивает наивысшую пространственную разрешающую способность глаза.</p>
              <p><strong>Изображение:</strong> Оптическая система глаза формирует на сетчатке <em>действительное, уменьшенное и перевёрнутое</em> изображение, которое инвертируется в зрительной коре V1.</p>
            `,
            badges: ['Fovea centralis', 'Палочки & Колбочки', 'Инвертированное изображение', '120 млн фоторецепторов']
          },
          sclera: {
            title: 'Склера (Sclera)',
            latin: 'Tunica fibrosa oculi • Pars posterior',
            diopters: 'Опорный каркас',
            n: 'Непрозрачна',
            innerv: 'Nn. ciliares',
            biomech: 'Коллагеновый тургор (15–22 мм рт. ст.)',
            text: `
              <p><strong>Склера</strong> («белок глаза») — плотная фиброзная оболочка из беспорядочно ориентированных пучков коллагена I типа и эластина, обеспечивающая поддержание формы и тургора глаза под внутриглазным давлением.</p>
              <p>К ней крепятся 6 глазодвигательных мышц, обеспечивающих сочетанное движение глазных яблок.</p>
            `,
            badges: ['Коллаген I', 'Внутриглазное давление', 'Мышечные крепления']
          },
          choroid: {
            title: 'Сосудистая оболочка (Choroidea)',
            latin: 'Tunica vasculosa oculi • Uvea posterior',
            diopters: 'Трофика наружной сетчатки',
            n: '5 слоёв',
            innerv: 'Nn. ciliares (симпатика и парасимпатика)',
            biomech: 'Кровоток 600–800 мл/100 г/мин',
            text: `
              <p><strong>Хориоидея</strong> — самый васкуляризованный слой глаза, обеспечивающий питание фоторецепторов и РПЭ, которые не имеют собственных сосудов.</p>
              <p><strong>Особенность кровотока:</strong> хориокапилляры имеют широкий просвет и фенестрированный эндотелий, а скорость кровотока здесь выше, чем в любом другом органе. Это создаёт высокий градиент кислорода для наружных слоёв сетчатки.</p>
              <p><strong>Патофизиология:</strong> возрастная дегенерация макулы (AMD) связана с утолщением мембраны Бруха, накоплением друз и нарушением обмена между хориокапиллярами и РПЭ. Хориоидальная неоваскуляризация — основная причина внезапной потери зрения при «влажной» форме AMD.</p>
            `,
            badges: ['Слой Галлера', 'Слой Заттлера', 'Хориокапилляры', 'Мембрана Бруха', 'AMD']
          },
          vitreous: {
            title: 'Стекловидное тело (Corpus vitreum)',
            latin: 'Corpus vitreum • Gelatinum hyalicum',
            diopters: '1.336 (оптически гомогенно)',
            n: '99% воды',
            innerv: 'Не иннервировано',
            biomech: 'Гиалуроновая кислота + коллаген II',
            text: `
              <p><strong>Стекловидное тело</strong> — прозрачный гель, заполняющий заднюю камеру глазного яблока между хрусталиком и сетчаткой. Состоит на 99% из воды, связанной гиалуроновой кислотой, с разреженной сетью коллагеновых волокон.</p>
              <p><strong>Функции:</strong> поддержание тургора и формы глаза, амортизация сотрясений, плотное прижатие сетчатки к подлежащей сосудистой оболочке, оптическая прозрачность.</p>
              <p><strong>Патофизиология:</strong> с возрастом гель разжижается (синхизис) и отслаивается от сетчатки (синерезис) — появляются «мушки» и вспышки. Задняя отслойка стекловидного тела может осложниться разрывом сетчатки и её отслойкой, требующей неотложной лазерной или хирургической коррекции.</p>
            `,
            badges: ['Гиалуроновая кислота', 'Гиалоидная мембрана', 'Амортизация', 'Отслойка стекловидного тела']
          },
          chambers: {
            title: 'Камеры глаза и водянистая влага',
            latin: 'Camera anterior et posterior bulbi',
            diopters: '1.336',
            n: 'Обе камеры ~0.25 мл',
            innerv: 'Автономная регуляция оттока',
            biomech: 'ВГД 15–22 мм рт. ст.',
            text: `
              <p><strong>Передняя камера</strong> — пространство между задней поверхностью роговицы и передней поверхностью радужки; <strong>задняя камера</strong> — узкая щель между радужкой и хрусталиком, сообщающаяся с передней через зрачок.</p>
              <p><strong>Водянистая влага</strong> секретируется цилиарными отростками (2.0–2.5 мкл/мин), проходит через зрачок в переднюю камеру и оттекает через трабекулярную сеть в шлеммов канал (≈0.24 мкл/мин) и далее в венозную систему.</p>
              <p><strong>Инвертированный ток:</strong> при блокаде зрачка (зрачковый блок) влага накапливается в задней камере, радужка выпячивается («бомбаж»), угол камеры закрывается и внутриглазное давление резко растёт — механизм закрытоугольной глаукомы.</p>
            `,
            badges: ['Передняя камера', 'Задняя камера', 'ВГД', 'Секреция влаги', 'Зрачковый блок']
          },
          angle: {
            title: 'Угол передней камеры (Angulus iridocornealis)',
            latin: 'Angulus iridocornealis • Tramus trabecularis',
            diopters: 'Путь оттока влаги',
            n: 'Трабекулярная сеть + шлеммов канал',
            innerv: 'Симпатическая регуляция',
            biomech: 'Сопротивление оттоку 2–4 мм рт. ст./мкл/мин',
            text: `
              <p><strong>Угол передней камеры</strong> образован задней поверхностью роговицы, склерой и корнем радужки. В нём расположена <strong>трабекулярная сеть</strong> — пористая структура из коллагеновых пластин, через которую водянистая влага фильтруется в <strong>шлеммов канал</strong> (venous sinus sclerae).</p>
              <p><strong>Регуляция ВГД:</strong> до 90% оттока идёт через трабекулярный путь, остальное — увеосклеральный путь. Сопротивление трабекулярной сети определяет уровень внутриглазного давления.</p>
              <p><strong>Патофизиология:</strong> первичная открытоугольная глаукома развивается при повышении сопротивления трабекулярной сети (накопление экстрацеллюлярного матрикса, снижение клеточности). Закрытоугольная глаукома — при механическом блоке угла корнем радужки. Оба механизма ведут к прогрессирующей гибели ганглиозных клеток и сужению полей зрения.</p>
            `,
            badges: ['Трабекулярная сеть', 'Шлеммов канал', 'Отток влаги', 'Глаукома', 'ВГД']
          },
          brainFrontal: {
            title: 'Лобная доля (Lobus frontalis)',
            latin: 'Lobus frontalis • Cortex praefrontalis',
            diopters: 'Центр программирования взгляда',
            n: 'Поля 8, 9, 10, 44, 46',
            innerv: 'Таламо-кортикальные проекции',
            biomech: 'Лобное глазное поле (FEF)',
            text: `
              <p><strong>Лобная доля</strong> содержит лобное глазное поле (Frontal Eye Fields, поле 8), управляющее произвольными саккадами и слежением за объектами.</p>
              <p><strong>Физиологическая роль:</strong> Программирование целенаправленного взгляда, контроль внимания и подавление рефлекторных поворотов глаз; обеспечивает произвольные саккадические движения глазных яблок.</p>
            `,
            badges: ['FEF (поле 8)', 'Саккады', 'Префронтальный контроль', 'Внимание']
          },
          brainParietal: {
            title: 'Теменная доля (Lobus parietalis)',
            latin: 'Lobus parietalis • Cortex parietalis posterior',
            diopters: 'Пространственная интеграция',
            n: 'Поля 5, 7, 39, 40',
            innerv: 'Дорсальный зрительный поток',
            biomech: 'Зрительно-моторная координация',
            text: `
              <p><strong>Теменная доля</strong> (затылочно-теменная область) — корковый конец дорсального потока «Где?». Интегрирует зрительную информацию с проприоцепцией для пространственной навигации.</p>
              <p><strong>Физиологическая роль:</strong> Оценка положения объектов в пространстве, планирование движений к цели (reach-to-grasp), зрительно-пространственное внимание.</p>
            `,
            badges: ['Дорсальный поток', 'Пространство', 'Зрительно-моторная координация', 'Внимание']
          },
          brainTemporal: {
            title: 'Височная доля (Lobus temporalis)',
            latin: 'Lobus temporalis • Cortex temporalis',
            diopters: 'Распознавание объектов',
            n: 'Поля 20, 21, 22, 37',
            innerv: 'Вентральный зрительный поток',
            biomech: 'Круг веретёнаобразной извилины',
            text: `
              <p><strong>Височная доля</strong> — корковый конец вентрального потока «Что?». Включает нижнюю височную извилину и круг веретёнаобразной извилины (fusiform face area).</p>
              <p><strong>Физиологическая роль:</strong> Распознавание лиц, объектов, букв и цветов; зрительная память и ассоциации.</p>
            `,
            badges: ['Вентральный поток', 'Распознавание лиц', 'FFA', 'Зрительная память']
          },
          brainOccipital: {
            title: 'Затылочная доля (Lobus occipitalis)',
            latin: 'Lobus occipitalis • Cortex occipitalis',
            diopters: 'Первичная зрительная кора',
            n: 'Поля 17, 18, 19',
            innerv: 'Пучок Грациоле (Radiatio optica)',
            biomech: 'Шпорная борозда (Sulcus calcarinus)',
            text: `
              <p><strong>Затылочная доля</strong> содержит первичную зрительную кору V1 (поле 17) вдоль шпорной борозды, а также поясные зоны V2 и V3.</p>
              <p><strong>Физиологическая роль:</strong> Первичная обработка зрительного сигнала: детекция контуров, ориентации, пространственной частоты, цвета.</p>
            `,
            badges: ['Поле 17', 'Шпорная борозда', 'V1–V3', 'Корковая обработка']
          },
          brainstem: {
            title: 'Ствол мозга (Truncus encephali)',
            latin: 'Truncus encephali • Mesencephalon, Pons, Medulla',
            diopters: 'Проводящие пути и ядра',
            n: 'III, IV, VI пары ЧН',
            innerv: 'Ядра глазодвигательных нервов',
            biomech: 'Регуляция тонуса и рефлексов',
            text: `
              <p><strong>Ствол мозга</strong> объединяет средний мозг, мост и продолговатый мозг. Здесь расположены ядра глазодвигательных нервов (CN III, IV, VI), обеспечивающих движение глазных яблок.</p>
              <p><strong>Физиологическая роль:</strong> Проведение зрительных сигналов к коре, координация движений глаз, вегетативная регуляция (дыхание, сердцебиение), уровень бодрствования через ретикулярную формацию.</p>
            `,
            badges: ['CN III–VI', 'Глазодвигательные ядра', 'Ретикулярная формация', 'Проводящие пути']
          },
          midbrain: {
            title: 'Средний мозг (Mesencephalon)',
            latin: 'Mesencephalon • Tectum & Tegmentum',
            diopters: 'Подкорковые зрительные центры',
            n: 'Retinotectalis, Praetectalis',
            innerv: 'Ядра Якубовича–Эдингера–Вестфаля',
            biomech: 'Крыша четверохолмия (Tectum)',
            text: `
              <p><strong>Средний мозг</strong> — ключевой подкорковый центр зрительных рефлексов. Его крыша (tectum) включает верхние холмики, а покрышка (tegmentum) — претектальную область и ядра Эдингера–Вестфаля.</p>
              <p><strong>Физиологическая роль:</strong> Центры ориентировочного и зрачкового рефлексов, контроль вертикальных движений глаз, регуляция тонуса мышц и координации.</p>
            `,
            badges: ['Tectum', 'Ориентировочный рефлекс', 'Зрачковый рефлекс', 'Покрышка']
          },
          opticNerve: {
            title: 'Зрительный нерв (Nervus opticus)',
            latin: 'Nervus opticus • CN II',
            diopters: 'Проводник зрительных импульсов',
            n: '~1.2 млн аксонов',
            innerv: 'Ганглиозные клетки сетчатки',
            biomech: 'Миелинизированные аксоны',
            text: `
              <p><strong>Зрительный нерв</strong> формируется из аксонов ганглиозных клеток сетчатки и несёт зрительную информацию от глаза к хиазме. Вторая пара черепных нервов.</p>
              <p><strong>Физиологическая роль:</strong> Кодирование зрительного поля в виде потоков потенциалов действия, передающих пространственную и световую информацию.</p>
            `,
            badges: ['CN II', '1.2 млн аксонов', 'Миелин', 'Папилла зрительного нерва']
          },
          opticTract: {
            title: 'Зрительный тракт (Tractus opticus)',
            latin: 'Tractus opticus • Crus cerebri',
            diopters: 'Путь к ЛКТ',
            n: 'Аксоны после перекрёста',
            innerv: 'Латеральное коленчатое тело',
            biomech: 'Фасцикуляция волокон',
            text: `
              <p><strong>Зрительный тракт</strong> — участок пути от хиазмы до латерального коленчатого тела. Содержит уже перераспределённые волокна: контралатеральное поле зрения.</p>
              <p><strong>Физиологическая роль:</strong> Доставка зрительных сигналов к таламусу с сохранением топической организации полей зрения.</p>
            `,
            badges: ['Ретинотопическая организация', 'Путь к ЛКТ', 'Перераспределение полей']
          },
          radiation: {
            title: 'Зрительная лучистость (Пучок Грациоле)',
            latin: 'Radiatio optica • Geniculocalcarine tract',
            diopters: 'Путь ЛКТ ➔ V1',
            n: 'Петля Мейера + прямые волокна',
            innerv: 'Кора V1 (шпорная борозда)',
            biomech: 'Веерообразное распространение',
            text: `
              <p><strong>Зрительная лучистость</strong> — веер волокон от ЛКТ к первичной зрительной коре. Височная часть (петля Мейера) огибает боковой желудочек, теменная идёт напрямую.</p>
              <p><strong>Физиологическая роль:</strong> Точная топическая доставка сигнала (ретинотопия) в V1: верхние волокна несут нижнюю половину поля зрения, нижние — верхнюю.</p>
            `,
            badges: ['Ретинотопия', 'Петля Мейера', 'Квадрантанопсия', 'Грациоле']
          },
          pretectal: {
            title: 'Претектальная область (Area praetectalis)',
            latin: 'Area praetectalis • Nuclei praetectales',
            diopters: 'Центр зрачкового рефлекса',
            n: 'Прямая + содружественная реакция',
            innerv: 'Афферент: зрительный нерв',
            biomech: 'Билатеральные проекции на ядра Э-В',
            text: `
              <p><strong>Претектальная область</strong> среднего мозга получает зрительные сигналы и передаёт их на <em>оба</em> ядра Якубовича–Эдингера–Вестфаля, обеспечивая содружественную реакцию зрачков.</p>
              <p><strong>Физиологическая роль:</strong> Замыкание дуги зрачкового рефлекса на свет: прямой миоз освещённого глаза и содружественный — контрлатерального. Также участвует в аккомодационной реакции.</p>
            `,
            badges: ['Зрачковый рефлекс', 'Билатеральные связи', 'Прямой + содружественный', 'Средний мозг']
          },
          edingerWestphal: {
            title: 'Ядро Якубовича–Эдингера–Вестфаля',
            latin: 'Nucleus accessorius nervi oculomotorii',
            diopters: 'Парасимпатический рефлекторный центр',
            n: 'Преганглионарные волокна',
            innerv: 'N. oculomotorius (CN III)',
            biomech: 'Сфинктер зрачка + ресничная мышца',
            text: `
              <p><strong>Добавочное ядро глазодвигательного нерва</strong> — источник парасимпатических волокон, идущих через ресничный ганглий к сфинктеру зрачка (миоз) и ресничной мышце (аккомодация).</p>
              <p><strong>Физиологическая роль:</strong> Обеспечение зрачкового рефлекса на свет и аккомодационной реакции через парасимпатическую иннервацию сфинктера зрачка и ресничной мышцы.</p>
            `,
            badges: ['Парасимпатика', 'CN III', 'Миоз', 'Аккомодация', 'Ресничный ганглий']
          },
          v2v5: {
            title: 'Ассоциативные зоны (V2–V5)',
            latin: 'Areae associativae visuales • V2, V3, V4, V5/MT',
            diopters: 'Иерархическая обработка',
            n: 'Поля 18, 19, 37',
            innerv: 'Кортико-кортикальные связи',
            biomech: 'Параллельные потоки анализа',
            text: `
              <p><strong>Ассоциативные зрительные зоны</strong> выполняют углублённую обработку: V2 — контуры и фигуры, V3 — динамические формы, V4 — цвет и форма, V5/MT — движение.</p>
              <p><strong>Физиологическая роль:</strong> Формирование целостного зрительного восприятия: V4 обеспечивает цветовой анализ, V5/MT — восприятие и оценку движения объектов.</p>
            `,
            badges: ['V2–V5', 'Цвет', 'Движение', 'Хроматический анализ', 'Восприятие движения']
          },
          thalamus: {
            title: 'Таламус (Thalamus)',
            latin: 'Thalamus dorsalis • Зрительный бугор',
            diopters: 'Сортировочный хаб сигналов',
            n: 'Все модальности, кроме обоняния',
            innerv: 'Таламо-кортикальные проекции',
            biomech: 'Парное яйцевидное ядро серого вещества',
            text: `
              <p><strong>Таламус</strong> — парное яйцевидное скопление серого вещества в геометрическом центре головы. Является «сортировочным хабом»: через него проходят все сигналы чувств (кроме обоняния) на пути к коре.</p>
              <p><strong>Зрительная роль:</strong> Латеральное коленчатое тело (ЛКТ) таламуса — обязательное реле зрительного пути: сетчатка ➔ ЛКТ ➔ первичная зрительная кора V1. Таламус отбирает и усиливает значимые зрительные стимулы.</p>
            `,
            badges: ['Зрительный бугор', 'ЛКТ', 'Таламо-кортикальные пути', 'Сортировка сигналов']
          },
          hypothalamus: {
            title: 'Гипоталамус (Hypothalamus)',
            latin: 'Hypothalamus • Подбугорье',
            diopters: 'Вегетативный и эндокринный контроль',
            n: 'Ядра супраоптическое, паравентрикулярное',
            innerv: 'Гипофизарная система',
            biomech: 'Гомеостаз: жажда, голод, температура, сон',
            text: `
              <p><strong>Гипоталамус</strong> расположен под таламусом и управляет вегетативными функциями и гомеостазом: жажда, голод, терморегуляция, цикл сон–бодрствование.</p>
              <p><strong>Физиологическая роль:</strong> Через гипофиз реализует эндокринный контроль; участвует в циркадных ритмах и адаптации к изменению освещённости, сопровождая зрительную активацию бодрствования.</p>
            `,
            badges: ['Гомеостаз', 'Терморегуляция', 'Цикл сон–бодрствование', 'Гипофизарная связь']
          },
          pituitary: {
            title: 'Гипофиз (Hypophysis)',
            latin: 'Hypophysis cerebri • Придаток мозга',
            diopters: 'Эндокринный контроль',
            n: 'Аденогипофиз + нейрогипофиз',
            innerv: 'Гипоталамо-гипофизарная портальная система',
            biomech: 'Свободно свисает на ножке под турецким седлом',
            text: `
              <p><strong>Гипофиз</strong> — небольшая железа, свисающая снизу на ножке под гипоталамусом (над турецким седлом, прямо под зрительным перекрёстом). Состоит из аденогипофиза и нейрогипофиза.</p>
              <p><strong>Физиологическая роль:</strong> Центральный орган эндокринной регуляции — вырабатывает гормоны, управляющие ростом, обменом веществ и репродуктивной функцией; работает под контролем гипоталамуса.</p>
            `,
            badges: ['Эндокринная система', 'Гормоны', 'Ножка', 'Под хиазмой']
          },
          epiphysis: {
            title: 'Шишковидное тело / Эпифиз (Corpus pineale)',
            latin: 'Epiphysis cerebri • Шишковидная железа',
            diopters: 'Выработка мелатонина',
            n: 'Эпиталамус',
            innerv: 'Ретино-гипоталамический путь',
            biomech: 'Реакция на свет через циркадные ритмы',
            text: `
              <p><strong>Эпифиз</strong> (шишковидное тело) — часть эпиталамуса, расположенная сзади и сверху над таламусом. Выделяет гормон <strong>мелатонин</strong>, регулирующий суточные (циркадные) ритмы.</p>
              <p><strong>Физиологическая роль:</strong> Продукция мелатонина зависит от освещённости: свет через сетчатку подавляет секрецию, темнота — стимулирует. Обеспечивает связь зрительного сигнала с ритмом сон–бодрствование.</p>
            `,
            badges: ['Мелатонин', 'Циркадные ритмы', 'Эпиталамус', 'Связь со светом']
          },
          medulla: {
            title: 'Продолговатый мозг (Medulla oblongata)',
            latin: 'Medulla oblongata • Myelencephalon',
            diopters: 'Расширение спинного мозга',
            n: 'Ядра ЧН IX–XII, дыхательные, сердечные',
            innerv: 'Вегетативные центры жизнеобеспечения',
            biomech: 'Проводящие пути вверх/вниз',
            text: `
              <p><strong>Продолговатый мозг</strong> — нижний отдел ствола, непосредственно переходящий в спинной мозг. Здесь расположены жизненно важные центры: дыхания, сердцебиения, глотания.</p>
              <p><strong>Физиологическая роль:</strong> Автоматическая регуляция дыхания и сердечного ритма, проведение зрительных и двигательных путей между спинным мозгом и вышележащими отделами, рефлексы глотания и кашля.</p>
            `,
            badges: ['Центры дыхания', 'Сердцебиение', 'Глотание', 'Переход в спинной мозг']
          },
          pons: {
            title: 'Варолиев мост (Pons)',
            latin: 'Pons Varolii • Metencephalon',
            diopters: 'Поперечный валик ствола',
            n: 'Ядра ЧН V–VIII',
            innerv: 'Связь полушарий с мозжечком',
            biomech: 'Мимика и жевание',
            text: `
              <p><strong>Варолиев мост</strong> — поперечный валик ствола мозга выше продолговатого мозга. Содержит поперечные волокна, соединяющие полушария большого мозга с мозжечком.</p>
              <p><strong>Физиологическая роль:</strong> Координация мимики и жевания (через ядра тройничного и лицевого нервов), передача информации между корой и мозжечком, участие в регуляции дыхания и сна.</p>
            `,
            badges: ['Мост', 'Мимика', 'Жевание', 'Связь с мозжечком']
          },
          cerebellum: {
            title: 'Мозжечок (Cerebellum)',
            latin: 'Cerebellum • Малый мозг',
            diopters: 'Координация и равновесие',
            n: 'Полушария + червь, листки (фолии)',
            innerv: 'Вестибуло- и спино-церебеллярные пути',
            biomech: 'Тонкие параллельные извилины',
            text: `
              <p><strong>Мозжечок</strong> («малый мозг») расположен сзади под затылочными долями. Состоит из двух полушарий, соединённых червём, и покрыт тонкими параллельными извилинами — листками (фолиями).</p>
              <p><strong>Физиологическая роль:</strong> Координация произвольных движений, поддержание равновесия и мышечного тонуса, плавность и точность двигательных актов, включая быстрые повороты глаз и головы.</p>
            `,
            badges: ['Координация', 'Равновесие', 'Мышечный тонус', 'Листки (фолии)']
          },
          vermis: {
            title: 'Червь мозжечка (Vermis cerebelli)',
            latin: 'Vermis cerebelli • Срединная часть',
            diopters: 'Стабилизация позы и взгляда',
            n: 'Срединная зона мозжечка',
            innerv: 'Вестибулярные и проприоцептивные входы',
            biomech: 'Осевая координация туловища',
            text: `
              <p><strong>Червь</strong> — срединная структура, соединяющая полушария мозжечка. Отвечает за координацию движений туловища и стабилизацию позы.</p>
              <p><strong>Физиологическая роль:</strong> Регуляция мышечного тонуса осевой мускулатуры, поддержание равновесия, точная настройка положения глаз и головы при слежении за объектом.</p>
            `,
            badges: ['Поза', 'Равновесие', 'Осевая координация', 'Стабилизация взгляда']
          },
          colliculusInferior: {
            title: 'Нижний холмик (Colliculus inferior)',
            latin: 'Colliculus inferior • Часть четверохолмия',
            diopters: 'Слуховые рефлексы',
            n: 'Ядро нижнего холмика',
            innerv: 'Слуховые проекции от ядер ствола',
            biomech: 'Пара бугорков под верхними холмиками',
            text: `
              <p><strong>Нижние холмики</strong> — два бугорка задней (дорсальной) поверхности среднего мозга ниже верхних холмиков. Служат подкорковым центром слуховой ориентации.</p>
              <p><strong>Физиологическая роль:</strong> Обработка слуховых сигналов и запуск поворота головы к источнику звука; работают параллельно с верхними холмиками (зрительные рефлексы) в составе четверохолмия.</p>
            `,
            badges: ['Четверохолмие', 'Слух', 'Ориентация на звук', 'Поворот головы']
          },
          radiationMeyer: {
            title: 'Петля Мейера (Loop of Meyer)',
            latin: 'Fibrae temporales • Нижние волокна лучистости',
            diopters: 'Верхняя половина поля зрения',
            n: 'Нижние волокна от ЛКТ',
            innerv: 'Височная доля ➔ V1',
            biomech: 'Петля вперёд и вниз в височную долю',
            text: `
              <p><strong>Петля Мейера</strong> — нижние волокна зрительной лучистости, которые делают характерную петлю вперёд и вниз в височную долю, огибая боковой желудочек, прежде чем уйти назад в затылочную кору.</p>
              <p><strong>Физиологическая роль:</strong> Несёт информацию о <em>верхней половине</em> поля зрения. Своеобразная топика волокон обеспечивает точную ретинотопическую проекцию в V1.</p>
            `,
            badges: ['Височная петля', 'Верхнее поле зрения', 'Ретинотопия', 'Огибание желудочка']
          },
          radiationSuperior: {
            title: 'Верхние волокна лучистости',
            latin: 'Fibrae parietales • Radiatio optica superior',
            diopters: 'Нижняя половина поля зрения',
            n: 'Верхние волокна от ЛКТ',
            innerv: 'Теменная доля ➔ V1',
            biomech: 'Прямой путь через теменную долю',
            text: `
              <p><strong>Верхние волокна</strong> зрительной лучистости идут более прямо через теменную долю назад, без петли, к первичной зрительной коре.</p>
              <p><strong>Физиологическая роль:</strong> Несут информацию о <em>нижней половине</em> поля зрения. Вместе с петлёй Мейера формируют полный веер топической доставки зрительного сигнала в V1.</p>
            `,
            badges: ['Теменной путь', 'Нижнее поле зрения', 'Прямые волокна', 'Веер Грациоле']
          },
          corpusCallosum: {
            title: 'Мозолистое тело (Corpus callosum)',
            latin: 'Corpus callosum • Commissura magna',
            diopters: 'Мост между полушариями',
            n: '~200 млн аксонов',
            innerv: 'Межполушарная комиссура',
            biomech: 'Толстый дугообразный пучок волокон',
            text: `
              <p><strong>Мозолистое тело</strong> — толстый дугообразный мост из нервных волокон на дне продольной щели, сшивающий левое и правое полушария большого мозга.</p>
              <p><strong>Физиологическая роль:</strong> Обеспечивает межполушарную интеграцию — согласованную обработку зрительной информации, поступающей из обоих глаз, и единство восприятия.</p>
            `,
            badges: ['Межполушарная связь', 'Комиссура', 'Интеграция', '200 млн аксонов']
          },
          cingulate: {
            title: 'Поясная извилина (Gyrus cinguli)',
            latin: 'Gyrus cinguli • Лимбическая доля',
            diopters: 'Внутреннее кольцо вокруг мозолистого тела',
            n: 'Поясная борозда (сверху) + борозда мозолистого тела (снизу)',
            innerv: 'Лимбическая система',
            biomech: 'Дуга ➔ перешеек ➔ парагиппокампальная извилина',
            text: `
              <p><strong>Поясная извилина</strong> — дугообразная извилина лимбической доли на медиальной поверхности полушарий. Ограничена поясной бороздой (сверху) и бороздой мозолистого тела (снизу), огибая мозолистое тело.</p>
              <p><strong>Физиологическая роль:</strong> Сзади через перешеек переходит в парагиппокампальную извилину. Участвует в эмоциональной оценке зрительных стимулов, внимании и мотивации.</p>
            `,
            badges: ['Лимбическая доля', 'Поясная борозда', 'Эмоции', 'Внимание']
          },
          parahippocampal: {
            title: 'Парагиппокампальная извилина (Gyrus parahippocampalis)',
            latin: 'Gyrus parahippocampalis • Uncus',
            diopters: 'Медиальная височная доля',
            n: 'Переходит спереди в крючок (uncus)',
            innerv: 'Гиппокампальная формация',
            biomech: 'Мост лимбической доли к гиппокампу',
            text: `
              <p><strong>Парагиппокампальная извилина</strong> — продолжение поясной извилины вниз в медиальной поверхности височной доли; спереди заканчивается крючком (uncus).</p>
              <p><strong>Физиологическая роль:</strong> Ключевое звено зрительной памяти и распознавания мест; связывает зрительную кору с гиппокампом, обеспечивая запоминание зрительных сцен.</p>
            `,
            badges: ['Крючок (uncus)', 'Медиальная височная доля', 'Зрительная память', 'Распознавание мест']
          },
          hippocampus: {
            title: 'Гиппокамп (Hippocampus)',
            latin: 'Hippocampus • Формация гиппокампа',
            diopters: 'Формирование памяти',
            n: 'Изогнутая структура медиальной височной доли',
            innerv: 'Трисинаптический путь',
            biomech: 'Связь с парагиппокампальной извилиной',
            text: `
              <p><strong>Гиппокамп</strong> — изогнутая структура в глубине медиальной височной доли, заложенная внутри лимбической доли. Ключевой орган консолидации памяти.</p>
              <p><strong>Физиологическая роль:</strong> Формирование и закрепление новых воспоминаний, пространственная навигация и карта окружения; преобразование кратковременной зрительной информации в долговременную память.</p>
            `,
            badges: ['Память', 'Консолидация', 'Пространственная навигация', 'Медиальная височная доля']
          },
          amygdala: {
            title: 'Миндалевидное тело (Corpus amygdaloideum)',
            latin: 'Amygdala • Миндалина мозга',
            diopters: 'Эмоциональные реакции',
            n: 'Базолатеральный и корковый комплексы',
            innerv: 'Лимбическая система',
            biomech: 'Спереди гиппокампа в медиальной височной доле',
            text: `
              <p><strong>Миндалевидное тело</strong> — скопление серого вещества спереди гиппокампа в медиальной височной доле. Центр эмоциональной оценки и аффективных реакций.</p>
              <p><strong>Физиологическая роль:</strong> Быстрая оценка эмоциональной значимости зрительных стимулов, формирование эмоциональной памяти, реакции страха и удовольствия, модуляция внимания.</p>
            `,
            badges: ['Эмоции', 'Эмоциональная память', 'Реакции страха', 'Лимбическая система']
          },
          insula: {
            title: 'Островковая доля (Insula)',
            latin: 'Insula • Пятая доля мозга',
            diopters: 'Скрытый участок в глубине латеральной борозды',
            n: 'Длинные и короткие извилины островка',
            innerv: 'Окружена круговой бороздой островка',
            biomech: 'Разделена центральной бороздой островка',
            text: `
              <p><strong>Островковая доля</strong> — скрытый конусовидный пятый участок коры в глубине латеральной борозды, окружённый круговой бороздой островка. Центральной бороздой островка делится на длинные и короткие извилины.</p>
              <p><strong>Физиологическая роль:</strong> Вкусовое восприятие, интероцепция (ощущение внутренних органов), эмоциональные реакции и интеграция внутренних состояний со зрительной информацией.</p>
            `,
            badges: ['Пятая доля', 'Вкус', 'Интероцепция', 'Эмоциональные реакции']
          },
          centralSulcus: {
            title: 'Центральная борозда (Sulcus centralis)',
            latin: 'Sulcus centralis (rolandicus) • Fissura centralis',
            diopters: 'Граница лобной и теменной долей',
            n: 'Разделяет моторную и соматосенсорную кору',
            innerv: 'Ориентир рельефа полушария',
            biomech: 'Глубокая борозда от верхнего края вбок и вперёд',
            text: `
              <p><strong>Центральная (роландова) борозда</strong> — одна из трёх главных «линий разлома» полушария. Идёт от верхнего края вбок и вперёд, отделяя лобную долю (спереди) от теменной (сзади).</p>
              <p><strong>Физиологическая роль:</strong> Спереди неё расположена предцентральная извилина (главная моторная кора), сзади — постцентральная (соматосенсорная). Борозда задаёт фундаментальную границу между двигательной и чувствительной зонами коры.</p>
            `,
            badges: ['Роландова борозда', 'Лобная ↔ теменная', 'Моторная ↔ соматосенсорная', 'Главный ориентир']
          },
          lateralSulcus: {
            title: 'Латеральная борозда (Sulcus lateralis)',
            latin: 'Sulcus lateralis (sylvius) • Fissura sylvii',
            diopters: 'Граница височной доли',
            n: 'Отделяет височную от лобной и теменной',
            innerv: 'В глубине — островковая доля',
            biomech: 'Глубокая горизонтальная щель сбоку полушария',
            text: `
              <p><strong>Латеральная (сильвиева) борозда</strong> — глубокая горизонтальная щель, отделяющая височную долю (снизу) от лобной и теменной (сверху). В её глубине скрыта островковая доля.</p>
              <p><strong>Физиологическая роль:</strong> Раздвигание борозды открывает островок (вкус, интероцепция). По заднему краю борозды лежит надкраевая извилина, в глубине верхней височной извилины — слуховая кора (извилины Гешля).</p>
            `,
            badges: ['Сильвиева борозда', 'Височная ↔ лобная/теменная', 'Островок в глубине', 'Надкраевая извилина']
          },
          parietoOccipital: {
            title: 'Теменно-затылочная борозда',
            latin: 'Sulcus parietooccipitalis',
            diopters: 'Граница теменной и затылочной долей',
            n: 'Медиальная поверхность полушария',
            innerv: 'Ограничивает клин (cuneus)',
            biomech: 'Косая борозда на медиальной стенке',
            text: `
              <p><strong>Теменно-затылочная борозда</strong> расположена на медиальной (внутренней) поверхности полушария и отделяет теменную долю от затылочной.</p>
              <p><strong>Физиологическая роль:</strong> Вместе с шпорной бороздой ограничивает треугольный клин (cuneus) затылочной доли. Ориентир границы между пространственной обработкой (теменная) и первичным зрением (затылочная).</p>
            `,
            badges: ['Медиальная поверхность', 'Теменная ↔ затылочная', 'Ограничивает клин']
          },
          precentral: {
            title: 'Предцентральная извилина (Gyrus precentralis)',
            latin: 'Gyrus precentralis • Cortex motorius primarius',
            diopters: 'Главная моторная кора',
            n: 'Поле 4 (по Бродманну)',
            innerv: 'Кортико-спинальный (пирамидный) путь',
            biomech: 'Карта мышц тела (гомункулус)',
            text: `
              <p><strong>Предцентральная извилина</strong> — извилина перед центральной бороздой, содержащая первичную моторную кору (поле 4). Это вертикальная <em>карта мышц всего тела</em> (моторный гомункулус).</p>
              <p><strong>Физиологическая роль:</strong> Генерация произвольных движений. Каждый участок извилины управляет конкретной мышечной группой; нижний отдел — движениями рта и языка, верхний — ногой и стопой.</p>
            `,
            badges: ['Моторная кора', 'Поле 4', 'Моторный гомункулус', 'Произвольные движения']
          },
          postcentral: {
            title: 'Постцентральная извилина (Gyrus postcentralis)',
            latin: 'Gyrus postcentralis • Cortex somatosensorius primarius',
            diopters: 'Первичная соматосенсорная кора',
            n: 'Поля 3, 1, 2',
            innerv: 'Таламо-кортикальные чувствительные пути',
            biomech: 'Карта чувствительности тела',
            text: `
              <p><strong>Постцентральная извилина</strong> — извилина за центральной бороздой, содержащая первичную соматосенсорную кору (поля 3, 1, 2). Здесь расположен <em>сенсорный гомункулус</em> — карта осязания, боли, температуры.</p>
              <p><strong>Физиологическая роль:</strong> Восприятие прикосновения, давления, температуры и боли от противоположной стороны тела; локализация и оценка качества ощущений.</p>
            `,
            badges: ['Соматосенсорная кора', 'Поля 3-1-2', 'Осязание/боль/температура', 'Сенсорный гомункулус']
          },
          broca: {
            title: 'Центр Брока (Area Brocae)',
            latin: 'Pars opercularis et triangularis • Gyrus frontalis inferior (слева)',
            diopters: 'Воспроизведение речи',
            n: 'Поля 44 и 45',
            innerv: 'Связи с моторной корой речевой мускулатуры',
            biomech: 'Нижняя лобная извилина доминантного полушария',
            text: `
              <p><strong>Центр Брока</strong> расположен в нижней лобной извилине левого (доминантного) полушария (поля 44 и 45). Отвечает за моторную организацию речи.</p>
              <p><strong>Физиологическая роль:</strong> Программирование и воспроизведение речи — координация движений языка, губ и гортани при говорении; построение грамматической структуры фразы.</p>
            `,
            badges: ['Речевая моторика', 'Поля 44–45', 'Доминантное полушарие', 'Воспроизведение речи']
          },
          wernicke: {
            title: 'Центр Вернике (Area Wernicke)',
            latin: 'Gyrus temporalis superior posterior • Pars supramarginalis',
            diopters: 'Понимание речи',
            n: 'Поле 22 (задний отдел верхней височной извилины)',
            innerv: 'Связи со слуховой корой и центром Брока',
            biomech: 'Задний отдел верхней височной извилины слева',
            text: `
              <p><strong>Центр Вернике</strong> расположен в заднем отделе верхней височной извилины доминантного полушария. Обеспечивает понимание устной и письменной речи.</p>
              <p><strong>Физиологическая роль:</strong> Декодирование смыслового содержания звуков речи, сопоставление слов с их значениями; связь восприятия речи с её воспроизведением через дугообразный пучок.</p>
            `,
            badges: ['Понимание речи', 'Поле 22', 'Слуховая ассоциация', 'Доминантное полушарие']
          },
          heschl: {
            title: 'Извилины Гешля (Gyri transversi)',
            latin: 'Gyri transversi (Heschl) • Cortex auditivus primarius',
            diopters: 'Первичная слуховая кора',
            n: 'Поля 41 и 42',
            innerv: 'Слуховые проекции от ЛКТ',
            biomech: 'Поперечные извилины в глубине верхней височной',
            text: `
              <p><strong>Извилины Гешля</strong> — поперечные извилины в глубине верхней височной извилины, содержащие первичную слуховую кору (поля 41, 42).</p>
              <p><strong>Физиологическая роль:</strong> Восприятие звуковых частот и громкости, тонотопическая организация (карта частот); исходная точка обработки речевых и музыкальных звуков.</p>
            `,
            badges: ['Слуховая кора', 'Поля 41–42', 'Тонотопия', 'Поперечные извилины']
          },
          supramarginal: {
            title: 'Надкраевая извилина (Gyrus supramarginalis)',
            latin: 'Gyrus supramarginalis • Площадка 40',
            diopters: 'Огибает конец латеральной борозды',
            n: 'Поле 40',
            innerv: 'Теменная интеграция',
            biomech: 'Дуга вокруг заднего конца сильвиевой борозды',
            text: `
              <p><strong>Надкраевая извилина</strong> — часть нижней теменной дольки, огибающая задний конец латеральной борозды (поле 40).</p>
              <p><strong>Физиологическая роль:</strong> Обработка тактильной информации, пространственное представление тела, участие в планировании движений руки и понимании жестов.</p>
            `,
            badges: ['Поле 40', 'Нижняя теменная долька', 'Огибает латеральную борозду', 'Планирование движений']
          },
          angular: {
            title: 'Угловая извилина (Gyrus angularis)',
            latin: 'Gyrus angularis • Площадка 39',
            diopters: 'Чтение, счёт, символы',
            n: 'Поле 39',
            innerv: 'Ассоциативная интеграция теменной, височной и затылочной долей',
            biomech: 'Задний конец нижней теменной дольки',
            text: `
              <p><strong>Угловая извилина</strong> — участок нижней теменной дольки (поле 39) на стыке теменной, височной и затылочной долей.</p>
              <p><strong>Физиологическая роль:</strong> Осмысление письменных символов и цифр, чтение, счёт, сопоставление зрительных образов со словами и значениями.</p>
            `,
            badges: ['Поле 39', 'Чтение и счёт', 'Осмысление символов', 'Ассоциативный стык']
          },
          temporalSup: {
            title: 'Верхняя височная извилина (Gyrus temporalis superior)',
            latin: 'Gyrus temporalis superior',
            diopters: 'Слуховая ассоциативная кора',
            n: 'Поле 22',
            innerv: 'Дугообразный пучок (связь с речью)',
            biomech: 'Верхний ряд под латеральной бороздой',
            text: `
              <p><strong>Верхняя височная извилина</strong> — верхний ряд височной доли под латеральной бороздой. Содержит извилины Гешля (слуховая кора) и, сзади слева, центр Вернике.</p>
              <p><strong>Физиологическая роль:</strong> Восприятие и анализ звуков, понимание речи, локализация источника звука.</p>
            `,
            badges: ['Поле 22', 'Слух', 'Центр Вернике', 'Дугообразный пучок']
          },
          temporalMid: {
            title: 'Средняя височная извилина (Gyrus temporalis medius)',
            latin: 'Gyrus temporalis medius',
            diopters: 'Зрительно-слуховая ассоциация',
            n: 'Поля 21, 37',
            innerv: 'Вентральный зрительный поток',
            biomech: 'Средний ряд височной доли',
            text: `
              <p><strong>Средняя височная извилина</strong> — средний ряд височной доли (поля 21, 37). Участвует в обработке сложной зрительной и слуховой информации.</p>
              <p><strong>Физиологическая роль:</strong> Распознавание знакомых объектов и лиц, зрительная память, сопоставление образов со словесными обозначениями.</p>
            `,
            badges: ['Поля 21, 37', 'Зрительная память', 'Распознавание объектов', 'Ассоциация']
          },
          temporalInf: {
            title: 'Нижняя височная извилина (Gyrus temporalis inferior)',
            latin: 'Gyrus temporalis inferior',
            diopters: 'Распознавание форм и лиц',
            n: 'Поле 20',
            innerv: 'Вентральный зрительный поток',
            biomech: 'Нижний ряд височной доли',
            text: `
              <p><strong>Нижняя височная извилина</strong> — нижний ряд височной доли (поле 20), входящая в вентральный зрительный поток «Что?».</p>
              <p><strong>Физиологическая роль:</strong> Распознавание сложных форм, контуров и лиц; зрительная идентификация объектов.</p>
            `,
            badges: ['Поле 20', 'Вентральный поток', 'Распознавание лиц', 'Зрительные формы']
          },
          fusiform: {
            title: 'Веретенообразная извилина (Gyrus fusiformis)',
            latin: 'Gyrus fusiformis (lateral occipitotemporalis)',
            diopters: 'Распознавание лиц и объектов',
            n: 'Поля 37, 20',
            innerv: 'Вентральный зрительный поток',
            biomech: 'Нижняя (базальная) поверхность височной доли',
            text: `
              <p><strong>Веретенообразная извилина</strong> — извилина на нижней (базальной) поверхности височной доли между затылочно-височной и коллатеральной бороздами.</p>
              <p><strong>Физиологическая роль:</strong> Включает веретенообразную лицевую зону (FFA) — распознавание лиц, а также цветов и сложных узоров; ключевой узел вентрального потока.</p>
            `,
            badges: ['FFA (лицевая зона)', 'Распознавание лиц', 'Цвет и узоры', 'Нижняя поверхность']
          },
          calcarine: {
            title: 'Шпорная борозда (Sulcus calcarinus)',
            latin: 'Sulcus calcarinus • Fissura calcarina',
            diopters: 'Дно и берега первичной зрительной коры',
            n: 'Граница клина и язычной извилины',
            innerv: 'V1 (поле 17) выстилает её дно',
            biomech: 'Глубокая горизонтальная борозда медиальной стенки',
            text: `
              <p><strong>Шпорная (калькариновая) борозда</strong> — глубокая горизонтальная борозда на медиальной стенке затылочной доли. Сверху она ограничивает клин (cuneus), снизу — язычную извилину.</p>
              <p><strong>Физиологическая роль:</strong> Вдоль её берегов и дна расположена первичная зрительная кора V1. Ретинотопически макула представлена на самом кончике затылочного полюса, периферия поля зрения — глубже вперёд по борозде.</p>
            `,
            badges: ['Калькаринова борозда', 'Дно V1', 'Клин сверху', 'Язычная извилина снизу']
          },
          cuneus: {
            title: 'Клин (Cuneus)',
            latin: 'Cuneus • Lobulus cunei',
            diopters: 'Треугольник над шпорной бороздой',
            n: 'Поля 17, 18, 19',
            innerv: 'Верхняя часть зрительного поля',
            biomech: 'Между шпорной и теменно-затылочной бороздами',
            text: `
              <p><strong>Клин</strong> — треугольный участок медиальной поверхности затылочной доли, ограниченный сверху теменно-затылочной бороздой, снизу — шпорной.</p>
              <p><strong>Физиологическая роль:</strong> Содержит части зрительной коры, отвечающие за восприятие нижней половины противоположного поля зрения; обработка зрительных контуров.</p>
            `,
            badges: ['Cuneus', 'Медиальная затылочная доля', 'Нижнее поле зрения', 'Зрительная кора']
          },
          lingual: {
            title: 'Язычная извилина (Gyrus lingualis)',
            latin: 'Gyrus lingualis • Lobulus lingualis',
            diopters: 'Ниже шпорной борозды',
            n: 'Поля 18, 19',
            innerv: 'Вентральный зрительный поток',
            biomech: 'Медиальная нижняя поверхность затылочной доли',
            text: `
              <p><strong>Язычная извилина</strong> — извилина на медиальной нижней поверхности затылочной доли, расположенная ниже шпорной борозды.</p>
              <p><strong>Физиологическая роль:</strong> Обработка зрительных образов, восприятие верхней половины противоположного поля зрения, цветовое зрение (вместе с зоной V4), зрительная память.</p>
            `,
            badges: ['Gyrus lingualis', 'Верхнее поле зрения', 'Цвет (V4)', 'Зрительная память']
          },
          retinotopy: {
            title: 'Ретинотопическая проекция V1',
            latin: 'Retinotopia • Топическая карта сетчатки в коре',
            diopters: 'Макула на кончике затылочного полюса',
            n: 'Инвертированная и зеркальная карта',
            innerv: 'Прямое соответствие точек поля зрения точкам коры',
            biomech: 'Макула — огромный объём, периферия — узкая полоса',
            text: `
              <p><strong>Ретинотопия</strong> — точное пространственное соответствие между точками сетчатки и участками первичной зрительной коры. Макула (центральное зрение) занимает огромную долю V1 на самом кончике затылочного полюса, периферия поля зрения — узкую полосу глубже вперёд по шпорной борозде.</p>
              <p><strong>Физиологическая роль:</strong> Обеспечивает идеальную геометрическую карту пространства в коре: каждая точка поля зрения имеет свой адрес в V1, что лежит в основе точной локализации объектов.</p>
            `,
            badges: ['Ретинотопия', 'Макула = большой объём', 'Карта поля зрения', 'Адрес в V1']
          },
          v2: {
            title: 'Зона V2 (Поле 18)',
            latin: 'Area striata secundaria • V2',
            diopters: 'Полукольцо вокруг V1',
            n: 'Поле 18',
            innerv: 'Проекции из V1',
            biomech: 'Окружает V1 полукольцом',
            text: `
              <p><strong>Зона V2</strong> (поле 18) полукольцом окружает первичную зрительную кору V1. Получает обработанные сигналы из V1.</p>
              <p><strong>Физиологическая роль:</strong> Стереоскопическая глубина (бинокулярная диспаратность), обработка контуров фигур и границ объектов; начало разделения потоков «Что?» и «Где?».</p>
            `,
            badges: ['Поле 18', 'Полукольцо V1', 'Стереоскопическая глубина', 'Контуры фигур']
          },
          v3: {
            title: 'Зоны V3 и V3A',
            latin: 'Areae V3, V3A',
            diopters: 'Динамическая форма объектов',
            n: 'Поля V3, V3A',
            innerv: 'Проекции из V1 и V2',
            biomech: 'Выше и латеральнее V2',
            text: `
              <p><strong>Зоны V3 и V3A</strong> расположены выше и латеральнее V2. Входят в дорсальный зрительный поток.</p>
              <p><strong>Физиологическая роль:</strong> Восприятие динамической формы объектов в движении, обработка глобальных контуров и направления движения.</p>
            `,
            badges: ['V3 / V3A', 'Динамическая форма', 'Дорсальный поток', 'Движение']
          },
          v4: {
            title: 'Зона V4 (Цветовое зрение)',
            latin: 'Area V4 • Cortex coloris',
            diopters: 'Цветовое зрение и сложные узоры',
            n: 'Поле V4',
            innerv: 'Вентральный зрительный поток',
            biomech: 'Нижняя поверхность: язычная и веретенообразная извилины',
            text: `
              <p><strong>Зона V4</strong> расположена на нижней поверхности затылочной и височной долей (язычная и веретенообразная извилины). Ключевой центр цветового восприятия.</p>
              <p><strong>Физиологическая роль:</strong> Анализ цвета (хроматическое зрение), восприятие сложных узоров и форм; часть вентрального потока «Что?».</p>
            `,
            badges: ['Зона V4', 'Цветовое зрение', 'Сложные узоры', 'Вентральный поток']
          },
          v5mt: {
            title: 'Зона V5 / MT (Детектор движения)',
            latin: 'Area V5 (MT) • Cortex motus',
            diopters: 'Скорость и направление движения',
            n: 'Поле V5/MT',
            innerv: 'Магноцеллюлярный путь (движение)',
            biomech: 'Стык затылочной, височной и теменной долей сбоку',
            text: `
              <p><strong>Зона V5/MT</strong> расположена на стыке затылочной, височной и теменной долей сбоку. Специализированный 3D-детектор движения.</p>
              <p><strong>Физиологическая роль:</strong> Восприятие скорости и направления движения объектов, оценка траекторий; ключевой узел дорсального потока «Где/Как?».</p>
            `,
            badges: ['V5 / MT', 'Скорость движения', 'Направление', 'Дорсальный поток']
          },
          frontalSup: {
            title: 'Верхняя лобная извилина (Gyrus frontalis superior)',
            latin: 'Gyrus frontalis superior',
            diopters: 'Высшие когнитивные функции',
            n: 'Поля 6, 8, 9',
            innerv: 'Префронтальная ассоциативная кора',
            biomech: 'Верхний отдел переднего купола',
            text: `
              <p><strong>Верхняя лобная извилина</strong> — верхний отдел переднего купола лобной доли, ограниченный верхней лобной бороздой.</p>
              <p><strong>Физиологическая роль:</strong> Планирование движений, рабочая память, произвольное внимание и программирование сложных действий.</p>
            `,
            badges: ['Поля 6, 8, 9', 'Планирование', 'Рабочая память', 'Внимание']
          },
          frontalMid: {
            title: 'Средняя лобная извилина (Gyrus frontalis medius)',
            latin: 'Gyrus frontalis medius',
            diopters: 'Лобное глазное поле и внимание',
            n: 'Поля 8, 46',
            innerv: 'Префронтальная кора',
            biomech: 'Между верхней и нижней лобными бороздами',
            text: `
              <p><strong>Средняя лобная извилина</strong> расположена между верхней и нижней лобными бороздами. Содержит лобное глазное поле (поле 8).</p>
              <p><strong>Физиологическая роль:</strong> Контроль произвольных саккад (поворотов взгляда), направленное внимание, исполнительные функции.</p>
            `,
            badges: ['Поля 8, 46', 'FEF (глазное поле)', 'Саккады', 'Исполнительные функции']
          },
          frontalInf: {
            title: 'Нижняя лобная извилина (Gyrus frontalis inferior)',
            latin: 'Gyrus frontalis inferior • Pars opercularis, triangularis, orbitalis',
            diopters: 'Речь и зеркальные нейроны',
            n: 'Поля 44, 45, 47',
            innerv: 'Связи с речевой мускулатурой',
            biomech: 'Нижний отдел лобной доли над глазницей',
            text: `
              <p><strong>Нижняя лобная извилина</strong> — нижний отдел лобной доли (поля 44, 45, 47). В доминантном полушарии содержит центр Брока.</p>
              <p><strong>Физиологическая роль:</strong> Речевая моторика, обработка синтаксиса, а также зеркальные нейроны, участвующие в понимании действий других.</p>
            `,
            badges: ['Поля 44-45-47', 'Центр Брока', 'Речь', 'Зеркальные нейроны']
          },
          orbital: {
            title: 'Орбитальная поверхность (Gyri orbitales)',
            latin: 'Facies orbitalis • Gyrus rectus et gyri orbitales',
            diopters: 'Нижняя поверхность над глазницами',
            n: 'Поля 11, 47',
            innerv: 'Обонятельный тракт, лимбические связи',
            biomech: 'Прямая извилина + глазничные извилины',
            text: `
              <p><strong>Орбитальная (нижняя) поверхность</strong> лобной доли лежит над глазницами. Вдоль внутреннего края идёт прямая извилина, латеральнее — глазничные извилины, разделённые обонятельной и глазничными бороздами.</p>
              <p><strong>Физиологическая роль:</strong> Обонятельное восприятие (через обонятельный тракт) и высший социальный контроль — оценка значимости стимулов, регуляция поведения.</p>
            `,
            badges: ['Прямая извилина', 'Глазничные извилины', 'Обоняние', 'Социальный контроль']
          },
          olfactory: {
            title: 'Обонятельный тракт (Tractus olfactorius)',
            latin: 'Tractus olfactorius • Bulbus olfactorius',
            diopters: 'Проводник обонятельных сигналов',
            n: 'I пара черепных нервов',
            innerv: 'Обонятельная луковица',
            biomech: 'Лежит в обонятельной борозде орбитальной поверхности',
            text: `
              <p><strong>Обонятельный тракт</strong> лежит в обонятельной борозде на орбитальной поверхности лобной доли и ведёт от обонятельной луковицы к коре.</p>
              <p><strong>Физиологическая роль:</strong> Передача обонятельных сигналов. Обоняние — единственное чувство, минующее таламус и идущее напрямую в кору и лимбическую систему.</p>
            `,
            badges: ['I пара ЧН', 'Обоняние', 'Минует таламус', 'Лимбическая связь']
          },
          intraparietal: {
            title: 'Внутритемённая борозда (Sulcus intraparietalis)',
            latin: 'Sulcus intraparietalis',
            diopters: 'Делит теменную долю на дольки',
            n: 'Разделяет верхнюю и нижнюю теменные дольки',
            innerv: 'Зрительно-моторная интеграция',
            biomech: 'Косая борозда теменной доли',
            text: `
              <p><strong>Внутритемённая борозда</strong> делит теменную долю на верхнюю теменную дольку (пространственная ориентация) и нижнюю (надкраевая и угловая извилины).</p>
              <p><strong>Физиологическая роль:</strong> Зона зрительно-моторной интеграции — координация движений глаз и рук, пространственное внимание, обработка числовых представлений.</p>
            `,
            badges: ['Делит теменную долю', 'Верхняя/нижняя дольки', 'Зрительно-моторная связь', 'Пространство']
          },
          parietalSup: {
            title: 'Верхняя теменная долька (Lobulus parietalis superior)',
            latin: 'Lobulus parietalis superior • Поля 5, 7',
            diopters: 'Пространственная ориентация',
            n: 'Поля 5, 7',
            innerv: 'Дорсальный зрительный поток',
            biomech: 'Над внутритемённой бороздой',
            text: `
              <p><strong>Верхняя теменная долька</strong> — участок теменной доли выше внутритемённой борозды (поля 5, 7).</p>
              <p><strong>Физиологическая роль:</strong> Пространственная ориентация, восприятие положения тела в пространстве, координация движений к зрительной цели (reach-to-grasp).</p>
            `,
            badges: ['Поля 5, 7', 'Пространственная ориентация', 'Дорсальный поток', 'Координация']
          },
          occipitalGyri: {
            title: 'Затылочные извилины (Gyri occipitales)',
            latin: 'Gyri occipitales superiores, medii, inferiores',
            diopters: 'Наружная поверхность затылочной доли',
            n: 'Поля 18, 19',
            innerv: 'Ассоциативная зрительная кора',
            biomech: 'Верхняя, средняя и нижняя извилины',
            text: `
              <p><strong>Затылочные извилины</strong> (верхняя, средняя, нижняя) покрывают наружную поверхность затылочной доли, разделённые поперечными и латеральными затылочными бороздами.</p>
              <p><strong>Физиологическая роль:</strong> Высшая ассоциативная обработка зрительной информации (поля 18, 19) — анализ сложных сцен, целостное зрительное восприятие.</p>
            `,
            badges: ['Поля 18, 19', 'Наружная затылочная доля', 'Ассоциативное зрение', 'Сложные сцены']
          },
          occipitoTemporal: {
            title: 'Затылочно-височная борозда',
            latin: 'Sulcus occipitotemporalis (collateralis)',
            diopters: 'Граница нижней поверхности височной доли',
            n: 'Ограничивает веретенообразную извилину',
            innerv: 'Вентральный зрительный поток',
            biomech: 'Продольная борозда базальной поверхности',
            text: `
              <p><strong>Затылочно-височная борозда</strong> проходит на нижней (базальной) поверхности височной и затылочной долей, ограничивая латеральную и медиальную затылочно-височные извилины.</p>
              <p><strong>Физиологическая роль:</strong> Разделяет зоны распознавания лиц и объектов (веретенообразная извилина) от обработки зрительной памяти и значимости стимулов.</p>
            `,
            badges: ['Базальная поверхность', 'Веретенообразная извилина', 'Распознавание лиц', 'Зрительная память']
          },
          eyeball_full: {
            title: 'Глазное яблоко в сборе (Bulbus oculi)',
            latin: 'Bulbus oculi • Axis opticus 24.0 mm',
            diopters: 'ПЗО 24.0 мм • IPD 64.0 мм',
            n: '6 оптических компонентов',
            innerv: 'II пара — зрительный нерв',
            biomech: 'Оптическая ось, аккомодация и гидродинамика',
            text: `
              <p><strong>Глазное яблоко</strong> — почти сферическая камера диаметром около 24 мм (передне-задняя ось). Его оболочки и прозрачные среды образуют единую оптическую систему.</p>
              <ul>
                <li><strong>Роговица</strong> — прозрачный выпуклый мениск с наибольшей преломляющей силой (~43 D); её кривизна задаёт первичную фокусировку.</li>
                <li><strong>Радужка</strong> — диафрагма с антагонистами: кольцевой сфинктер (миоз) и радиальный дилататор (мидриаз) дозируют световой поток.</li>
                <li><strong>Хрусталик</strong> — двояковыпуклая линза на 36 цинновых связках: натяжение связок меняет его кривизну и оптическую силу (аккомодация).</li>
                <li><strong>Стекловидное тело</strong> — прозрачный гель, сохраняющий форму камеры и оптическую прозрачность.</li>
                <li><strong>Сетчатка</strong> — светочувствительная оболочка с макулой (максимум колбочек) и диском зрительного нерва (слепое пятно).</li>
                <li><strong>Склера</strong> — фиброзная капсула, продолжающаяся в оболочки зрительного нерва.</li>
              </ul>
              <p><strong>Как смотреть:</strong> вращайте колесом мыши — зум идёт строго в точку под курсором; нажмите <b>«🧩 Разобрать по частям»</b> — шесть компонентов выстроятся в ровную полосу без вылета за кадр.</p>
            `,
            badges: ['ПЗО 24 мм', 'Роговица + хрусталик', 'Радужка', 'Сетчатка', 'Склера', 'Зрительный нерв']
          }
        }[organKey];

        if (!data) return;

        document.getElementById('physio-organ-title').textContent = data.title;
        document.getElementById('physio-organ-latin').textContent = data.latin;
        document.getElementById('physio-data-diopters').textContent = data.diopters;
        document.getElementById('physio-data-n').textContent = data.n;
        document.getElementById('physio-data-innerv').textContent = data.innerv;
        document.getElementById('physio-data-biomech').textContent = data.biomech;
        // Послойный состав структуры (гистология) — единый блок для всех карточек
        const EYE_LAYER_KEYS = {
          cornea: ISO_LAYER_SETS.cornea,
          sclera: ISO_LAYER_SETS.sclera,
          iris: ISO_LAYER_SETS.iris,
          ciliary: ISO_LAYER_SETS.ciliary,
          choroid: ISO_LAYER_SETS.choroid,
          retina: ISO_LAYER_SETS.retina,
          lens: ISO_LAYER_SETS.lens,
          vitreous: ISO_LAYER_SETS.vitreous,
          chambers: ISO_LAYER_SETS.chambers,
          angle: ISO_LAYER_SETS.chambers
        };
        const stack = EYE_LAYER_KEYS[organKey];
        let bodyHtml = data.text;
        if (stack && stack.length) {
          const hex = (c) => '#' + c.toString(16).padStart(6, '0');
          bodyHtml += '<div class="physio-layer-stack">'
            + '<div class="physio-layer-title">Послойный состав · ' + stack.length + ' слоёв</div>'
            + stack.map((L, i) =>
                '<div class="physio-layer-row">'
                + '<span class="physio-layer-swatch" style="background:' + hex(L.color) + '"></span>'
                + '<span class="physio-layer-idx">' + (i + 1) + '</span>'
                + '<span class="physio-layer-txt"><b>' + L.name + '</b><i>' + L.sub + '</i>'
                + (L.desc ? '<em>' + L.desc + '</em>' : '') + '</span>'
                + '</div>'
              ).join('')
            + '</div>';
        }
        document.getElementById('physio-text-body').innerHTML = bodyHtml;

        const badgeBox = document.getElementById('physio-badges');
        badgeBox.innerHTML = '';
        data.badges.forEach(b => {
          const sp = document.createElement('span');
          sp.className = 'physio-pill';
          sp.textContent = b;
          badgeBox.appendChild(sp);
        });

        const isoStage = document.getElementById('iso3d-stage');
        const backdropEl = document.getElementById('physio-backdrop');
        // При открытой 3D-изоляции полноэкранный backdrop не включается —
        // иначе он перехватывает вращение/зум сцены
        if (backdropEl && !this.isoOpen && !(isoStage && isoStage.classList.contains('active'))) {
          backdropEl.classList.add('active');
        }
        // Blur Reveal: перезапускаем анимацию проявления из-под размытия
        const card = this.physioCard || document.getElementById('physio-modal');
        card.classList.remove('active');
        // Принудительный reflow для перезапуска CSS-анимации
        void card.offsetWidth;
        card.classList.add('active');
        this.currentPhysioKey = organKey;

        // Focus & Fade Engine: плавная изоляция выбранного органа
        if (!silent) this.focusOrgan(organKey);
      }

      closePhysioCard(silent) {
        document.getElementById('physio-backdrop').classList.remove('active');
        document.getElementById('physio-modal').classList.remove('active');
        this.currentPhysioKey = null;
        // Закрываем 3D-изоляцию (если открыта) без рекурсии
        if (this.isoOpen) this.closeIsolation(true);
        // При закрытии карточки — возврат всех слоёв (если это не восстановление вкладки)
        if (!silent && this.state.focus.focusedId) {
          this.restoreAllLayers();
        }
      }

      closeMainMenu() {
        document.getElementById('main-menu-modal').classList.add('hidden');
        this.syncScenePause();
      }

      syncTabButtons(modId) {
        document.querySelectorAll('.tab-btn').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.module === modId);
        });
        this.scrollActiveTabIntoView();
      }

      // На телефоне лента вкладок прокручивается — активную вкладку подводим к центру,
      // не трогая вертикальный скролл страницы
      scrollActiveTabIntoView() {
        const strip = document.querySelector('.module-tabs');
        const active = strip && strip.querySelector('.tab-btn.active');
        if (!strip || !active) return;
        if (strip.scrollWidth <= strip.clientWidth + 4) return;
        const target = active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2;
        strip.scrollTo({ left: Math.max(0, target), behavior: 'smooth' });
      }

      onModuleSwitched(modId) {
        // Активный модуль доступен CSS и мобильной раскладке (data-module на <body>)
        document.body.dataset.module = modId;
        this.scrollActiveTabIntoView();
        this.updateTheoryText();
        const titles = {
          overview: 'Анатомия & Оптика Глаза',
          optics: 'Модуль 1: Рефракция & Аккомодация',
          biochem: 'Модуль 2: Фототрансдукция',
          retina: 'Модуль 3: Нейродинамика Сетчатки',
          pathways: 'Модуль 4: Зрительные Пути',
          brain3d: 'Модуль 5: 3D Мозг & Рефлексы',
          practicum: 'Модуль 6: Практикум (9 опытов)',
          fundus: 'Модуль 7: Глазное дно'
        };
        document.getElementById('panel-module-title').textContent = titles[modId] || 'Физиология';
      }

      updateTheoryText() {
        const curMod = this.state.getCurrentModule();
        if (curMod) {
          document.getElementById('theory-content').innerHTML = curMod.getTheoryContent();
        }
      }

      handleResize() {
        const dpr = adaptiveDpr();
        const w = window.innerWidth;
        const h = window.innerHeight;
        const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
        if (this.canvas.width !== bw || this.canvas.height !== bh) {
          this.canvas.width = bw;
          this.canvas.height = bh;
        }
        this.dprCounter.textContent = `dPR: ${dpr.toFixed(1)}`;
        this.syncHeaderHeight();
        if (this.isolation && this.isoOpen) this.isolation.resize();
      }

      // --header-height = реальная высота шапки (панели не перекрывают перенесённую навигацию)
      syncHeaderHeight() {
        const hdr = document.querySelector('.top-header');
        if (!hdr) return;
        const h = Math.ceil(hdr.getBoundingClientRect().height);
        if (h > 0) document.documentElement.style.setProperty('--header-height', h + 'px');
      }

      // --- ЕДИНАЯ ПАУЗА СЦЕНЫ ПРИ ОТКРЫТЫХ МЕНЮ/МОДАЛКАХ ---
      // Возвращает true, если 2D/3D-сцена полностью перекрыта интерфейсом.
      _sceneOverlayOpen() {
        const menu = document.getElementById('main-menu-modal');
        const table = document.getElementById('fundus-table-modal');
        const tour = document.getElementById('onboarding-backdrop');
        return !!((menu && !menu.classList.contains('hidden')) ||
          (table && !table.classList.contains('hidden')) ||
          (tour && tour.classList.contains('active')));
      }

      pauseScene() {
        if (this._overlayPaused) return;
        this._overlayPaused = true;
        this.dtAvg = 0;
        if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = null; }
      }

      resumeScene() {
        if (!this._overlayPaused) return;
        this._overlayPaused = false;
        this.lastTime = performance.now();
        if (!this._loopHidden && !this.rafId && this._loop) {
          this.rafId = requestAnimationFrame(this._loop);
        }
      }

      // Пересчитать паузу по фактическому состоянию оверлеев
      syncScenePause() {
        if (this._sceneOverlayOpen()) this.pauseScene();
        else this.resumeScene();
      }

      openMainMenu() {
        const menu = document.getElementById('main-menu-modal');
        if (!menu) return;
        menu.classList.remove('hidden');
        this.pauseScene();
      }

      startLoop() {
        // Отладочный доступ к приложению только по ?debug=1 — в обычном режиме
        // глобальных ссылок не создаём
        if (/[?&]debug=1/.test(location.search)) window.__BV = this;
        // Высота шапки меняется при переносе вкладок и загрузке шрифтов — следим за ней,
        // чтобы боковая панель не перекрывала навигацию.
        if (window.ResizeObserver && !this._hdrRO) {
          const hdr = document.querySelector('.top-header');
          if (hdr) {
            this._hdrRO = new ResizeObserver(() => this.syncHeaderHeight());
            this._hdrRO.observe(hdr);
            this.syncHeaderHeight();
          }
        }
        const loop = (now) => {
          // Меню/модальное окно: не планируем следующий кадр вообще. Это
          // полностью останавливает 2D/3D-рендер, а не просто скрывает его.
          if (this._loopHidden || this._overlayPaused) { this.rafId = null; return; }
          this.rafId = requestAnimationFrame(loop);

          // Стабильный deltaTime: скользящее среднее + защита от скачков после
          // переключения вкладки/фриза — анимации идут плавно на 60–120 FPS
          const rawDt = Math.min((now - this.lastTime) / 1000, 0.1);
          this.lastTime = now;
          this.dtAvg = this.dtAvg ? this.dtAvg + (rawDt - this.dtAvg) * 0.08 : rawDt;
          const dt = Math.min(rawDt, 0.05);

          // Адаптивный рендеринг: при просадке FPS плавно снижаем качество/DPR
          if (this.state.perf && this.state.perf.frame(dt)) this.handleResize();

          // --- ТЕПЛОВОЙ ГЕЙТИНГ: неактивный рендер-цикл не греет GPU/CPU ---
          const viewer3dOpen = !!(this.viewer3d && this.viewer3d.active);
          const isoOpen = !!this.isoOpen;
          const m5Active = this.state.currentModule === 'brain3d';
          // 2D-канвас виден только когда его не перекрывает 3D-сцена (M5 / инспектор / изоляция)
          const twoDVisible = !m5Active && !viewer3dOpen && !isoOpen;

          this.state.updateTelemetry(dt);
          this.camera.update(dt);

          const activeModule = this.state.getCurrentModule();
          if (activeModule) {
            activeModule.update(dt);
          }

          // Рисуем 2D-слой только когда он реально на экране
          if (twoDVisible) {
            this.render();
          }
          // Телеметрия/спарклайны — дёшево, держим живыми всегда
          this.renderTelemetryUI(now, dt);

          // 3D-инспектор органа (Three.js) — рендер только когда панель открыта
          if (viewer3dOpen) this.viewer3d.update(dt);
          // 3D-изоляция детали — рендер только когда сцена открыта
          if (isoOpen && this.isolation) this.isolation.update(dt);
          // M5-мозг обновляется внутри activeModule.update (только когда вкладка активна)
        };
        this._loop = loop;
        // Если приложение стартует с открытым меню, сцена не должна крутиться впустую.
        if (this._sceneOverlayOpen()) this._overlayPaused = true;
        if (!this._overlayPaused) this.rafId = requestAnimationFrame(loop);

        // Полная пауза rAF, когда вкладка браузера ушла в фон (экономия батареи/GPU)
        if (!this._visBound) {
          this._visBound = true;
          document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
              this._loopHidden = true;
              if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = null; }
            } else {
              this._loopHidden = false;
              this.lastTime = performance.now();
              if (!this.rafId && !this._overlayPaused) this.rafId = requestAnimationFrame(loop);
            }
          });
        }
      }

      render() {
        const dpr = adaptiveDpr();
        const w = this.canvas.width;
        const h = this.canvas.height;

        this.ctx.save();
        this.ctx.clearRect(0, 0, w, h);
        this.ctx.scale(dpr, dpr);
        // Плавные кривые без «лесенок» и резких углов
        this.ctx.lineJoin = 'round';
        this.ctx.lineCap = 'round';
        this.ctx.imageSmoothingEnabled = true;
        this.camera.apply(this.ctx, w / dpr, h / dpr);

        const activeModule = this.state.getCurrentModule();
        if (activeModule) {
          activeModule.render(this.ctx, this.camera);
        }

        this.ctx.restore();
      }

      renderTelemetryUI(now, dt) {
        document.getElementById('val-diopters').innerHTML = `${this.state.telemetry.diopters.toFixed(1)} <small>D</small>`;
        document.getElementById('val-pupil').innerHTML = `${this.state.telemetry.pupilDiameter.toFixed(1)} <small>мм</small>`;
        document.getElementById('val-potential').innerHTML = `${this.state.telemetry.photoreceptorPotential.toFixed(1)} <small>мВ</small>`;
        document.getElementById('val-cgmp').innerHTML = `${this.state.telemetry.cgmpConcentration.toFixed(2)} <small>мкМ</small>`;
        document.getElementById('val-spikes').innerHTML = `${Math.round(this.state.telemetry.ganglionSpikeFreq)} <small>Гц</small>`;

        const currentFps = Math.round(1 / Math.max(0.001, dt));
        this.fpsHistory.push(currentFps);
        if (this.fpsHistory.length > 30) this.fpsHistory.shift();
        const avgFps = Math.round(this.fpsHistory.reduce((a,b)=>a+b,0) / this.fpsHistory.length);
        this.fpsCounter.textContent = `${avgFps} FPS`;
        this.deltaCounter.textContent = `${(dt * 1000).toFixed(1)} ms`;

        this.drawSparkline('sparkline-diopters', this.state.history.diopters, '#00f0ff');
        this.drawSparkline('sparkline-pupil', this.state.history.pupil, '#fbbf24');
        this.drawSparkline('sparkline-potential', this.state.history.potential, '#a855f7');
        this.drawSparkline('sparkline-cgmp', this.state.history.cgmp, '#00ff9d');
        this.drawSparkline('sparkline-spikes', this.state.history.spikes, '#f43f5e');
      }

      drawSparkline(canvasId, data, color) {
        const cvs = document.getElementById(canvasId);
        if (!cvs) return;
        const ctx = cvs.getContext('2d');
        const w = cvs.clientWidth;
        const h = cvs.clientHeight;
        if (cvs.width !== w) cvs.width = w;
        if (cvs.height !== h) cvs.height = h;

        ctx.clearRect(0, 0, w, h);
        if (!data || data.length < 2) return;

        const min = Math.min(...data);
        const max = Math.max(...data) + 0.0001;

        ctx.beginPath();
        data.forEach((val, i) => {
          const x = (i / (data.length - 1)) * w;
          const y = h - ((val - min) / (max - min)) * (h - 6) - 3;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });

        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // ======================================================================
    // МОБИЛЬНЫЕ ШТОРКИ (BOTTOM SHEET): раскрытие/сворачивание одним тапом
    // Действует только на ≤ 768px (CSS), на ПК классы безвредны.
    // ======================================================================
    function setMobileSheet(panelId, btnId, open, openText, closeText) {
      const panel = document.getElementById(panelId);
      const btn = document.getElementById(btnId);
      if (!panel) return;
      panel.classList.toggle('sheet-open', !!open);
      if (btn) {
        btn.textContent = open ? closeText : openText;
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      }
    }
    function collapseMobileSheet(panelId, btnId, openText) {
      setMobileSheet(panelId, btnId, false, openText, openText);
    }
    function initMobileSheets() {
      const bind = (btnId, panelId, openText, closeText) => {
        const btn = document.getElementById(btnId);
        const panel = document.getElementById(panelId);
        if (!btn || !panel) return;
        btn.addEventListener('click', () => {
          setMobileSheet(panelId, btnId, !panel.classList.contains('sheet-open'), openText, closeText);
        });
      };
      bind('btn-m6-sheet', 'practicum-info', '▲ Теория и инструкция', '▼ Свернуть к сцене');
      bind('btn-side-sheet', 'side-panel', '▲ Развернуть теорию', '▼ Свернуть к сцене');
      bind('btn-physio-sheet', 'physio-modal', '▲ Текст и данные', '▼ Свернуть карточку');

      // M5: компактный тулбар — дополнительные инструменты по кнопке
      const tools = document.getElementById('btn-m5-tools');
      const tb = document.getElementById('module5-toolbar');
      if (tools && tb) {
        tools.addEventListener('click', () => {
          const open = tb.classList.toggle('tools-open');
          const label = tools.querySelector('span');
          if (label) label.textContent = open ? '✕ Скрыть инструменты' : '⚙ Инструменты 3D';
          tools.classList.toggle('active', open);
          tools.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
      }
    }

    let app = null;
    window.addEventListener('DOMContentLoaded', () => {
      app = new BioVisionApplication();
      app.startLoop();
      app.onboarding.checkAutoStart();
      initMobileSheets();
    });
