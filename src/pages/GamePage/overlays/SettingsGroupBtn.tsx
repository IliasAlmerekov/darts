import clsx from "clsx";
import styles from "./SettingsGroupBtn.module.css";

interface ButtonOption {
  label: string;
  id: string | number;
}

interface SettingsGroupProps {
  title: string;
  options: ReadonlyArray<ButtonOption>;
  selectedId?: string | number;
  onClick?: (id: string | number) => void;
}

const SettingsGroupBtn = ({
  title,
  options,
  selectedId,
  onClick,
}: SettingsGroupProps): React.JSX.Element => {
  const activeIndex = Math.max(
    0,
    options.findIndex((option) => option.id === selectedId),
  );

  return (
    <div className={styles.settingsContainer}>
      <div className={styles.gameSettings}>{title}</div>
      <div className={styles.buttonContainer}>
        <span
          className={styles.slider}
          style={{
            width: `calc((100% - 8px) / ${options.length})`,
            transform: `translateX(calc(${activeIndex} * 100%))`,
          }}
          aria-hidden="true"
        />
        {options.map((btn) => (
          <button
            key={btn.id}
            className={clsx(styles.settingsButton, {
              [styles.active ?? ""]: selectedId === btn.id,
            })}
            type="button"
            onClick={() => onClick?.(btn.id)}
          >
            {btn.label}
          </button>
        ))}
      </div>
    </div>
  );
};

export default SettingsGroupBtn;
