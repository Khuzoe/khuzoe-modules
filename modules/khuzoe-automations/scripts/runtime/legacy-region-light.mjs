const TYPE = "midi-qol.regionLight";

// Foundry 14 validates the stored subtype against DocumentTypeField.choices
// before constructing the system model. Register a reader only on this field.
// The server's model and the list of types offered by Create remain unchanged.
export function registerLegacyRegionLight() {
  const cfg = globalThis.CONFIG?.RegionBehavior;
  const Base = globalThis.foundry?.data?.regionBehaviors?.RegionBehaviorType;
  const fields = globalThis.foundry?.data?.fields;
  if (!Base || !fields || !cfg?.dataModels || cfg.dataModels[TYPE] || game.modules.get("midi-qol")?.active) return;

  const type = cfg.documentClass?.schema?.fields?.type;
  const choices = type?.choices;
  if (typeof choices !== "function" || !Array.isArray(choices())) return;

  // Deliberately passive. Existing AmbientLight documents stay under Foundry's
  // control. Loading, leaving or moving through a scene must not spawn, move
  // or remove a light, nor execute a missing module's events.
  class LegacyRegionLight extends Base {
    static defineSchema() {
      const field = (Field, label) => new Field({label, required: false, nullable: true, readonly: true, initial: undefined});
      return {
        dim: field(fields.NumberField, "Raggio luce fioca"),
        bright: field(fields.NumberField, "Raggio luce intensa"),
        color: field(fields.ColorField, "Colore"),
        alpha: field(fields.NumberField, "Opacità"),
        luminosity: field(fields.NumberField, "Luminosità"),
        animationType: field(fields.StringField, "Animazione"),
        animationSpeed: field(fields.NumberField, "Velocità"),
        animationIntensity: field(fields.NumberField, "Intensità"),
        lightDocId: field(fields.StringField, "ID luce ambientale")
      };
    }

    // Retain extra settings from different Midi versions on copy/export.
    static cleanData(data, options, state) {
      return super.cleanData(data, {...options, prune: false}, state);
    }
  }

  type.choices = () => {
    const current = choices();
    return current.includes(TYPE) ? current : [...current, TYPE];
  };
  cfg.dataModels[TYPE] = LegacyRegionLight;
  (cfg.typeLabels ??= {})[TYPE] ??= "Luce di regione · Midi-QOL";
  (cfg.typeIcons ??= {})[TYPE] ??= "fa-solid fa-lightbulb";
  (cfg.typeHints ??= {})[TYPE] ??= "Dati conservati da Khuzoe. Con Midi-QOL disattivato la luce ambientale resta indipendente dalla regione.";
}
