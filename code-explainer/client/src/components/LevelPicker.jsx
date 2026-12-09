export default function LevelPicker({ levels, value, onChange, disabled }) {
  return (
    <fieldset className="level-picker" disabled={disabled}>
      <legend>Explanation level</legend>
      <div className="segmented" role="radiogroup" aria-label="Explanation level">
        {levels.map((l) => (
          <label key={l.id} className={`seg${value === l.id ? ' is-on' : ''}`} title={l.hint}>
            <input type="radio" name="level" value={l.id} checked={value === l.id} onChange={() => onChange(l.id)} />
            <span>{l.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
