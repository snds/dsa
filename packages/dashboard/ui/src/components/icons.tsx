import * as React from "react"
import { Icon, type IconName } from "@unicron/ui/icon"
import { Spinner } from "@unicron/ui/spinner"

/**
 * The dashboard's icons, drawn by Unicron (IBM Carbon). Each keeps the name the dashboard used when
 * its icons were Phosphor, so call sites only changed their import. `weight="fill"` picks Carbon's
 * filled drawing where it has one (a starred item, a selected settings tab); elsewhere it's ignored.
 *
 * Carbon has no sparkle, pull request, GitHub mark or first/last caret: those use the closest
 * drawing (bot, merge, git repository, side-panel open/close) and say so here.
 */

type Props = Omit<React.SVGProps<SVGSVGElement>, "name" | "children" | "fill"> & { weight?: "regular" | "fill" | "bold" | "light" | "thin" | "duotone" }
export type DashboardIcon = React.FC<Props>

function make(name: IconName, filled?: IconName): DashboardIcon {
  const C: DashboardIcon = ({ weight, ...props }) => <Icon name={weight === "fill" && filled ? filled : name} {...props} />
  C.displayName = name
  return C
}

export const ArrowClockwiseIcon = make("renew")
export const ArrowDownIcon = make("arrow--down")
export const ArrowRightIcon = make("arrow--right")
export const ArrowSquareOutIcon = make("launch")
export const ArrowUpIcon = make("arrow--up")
export const ArrowsClockwiseIcon = make("restart")
export const ArrowsInLineVerticalIcon = make("arrows--vertical")
export const ArrowsOutLineVerticalIcon = make("unfold--open")
export const CaretDownIcon = make("chevron--down")
export const CaretLeftIcon = make("chevron--left")
// No first/last caret in Carbon: the thread panel opens and closes, so the side-panel drawings say it better.
export const CaretLineLeftIcon = make("side-panel--open")
export const CaretLineRightIcon = make("side-panel--close")
export const CaretRightIcon = make("chevron--right")
export const CaretUpIcon = make("chevron--up")
export const ChatCircleDotsIcon = make("chat")
export const ChatCircleIcon = make("chat")
export const CheckCircleIcon = make("checkmark--outline", "checkmark--filled")
export const CheckIcon = make("checkmark")
export const ClockCounterClockwiseIcon = make("history")
export const ClockIcon = make("time", "time--filled")
export const CopyIcon = make("copy")
export const CubeIcon = make("cube")
export const DownloadSimpleIcon = make("download")
export const FlaskIcon = make("chemistry")
export const GearSixIcon = make("settings")
export const GitBranchIcon = make("branch")
// No pull-request drawing in Carbon: merge is the nearest.
export const GitPullRequestIcon = make("merge")
// No brand marks in Carbon: a repository stands in for GitHub.
export const GithubLogoIcon = make("git--repo")
export const ImageBrokenIcon = make("no-image")
export const ImagesIcon = make("image")
export const InfoIcon = make("information")
export const KeyboardIcon = make("keyboard")
export const ListIcon = make("list")
export const MagnifyingGlassIcon = make("search")
export const MinusCircleIcon = make("subtract--alt")
export const NoteIcon = make("notebook")
export const PaperPlaneRightIcon = make("send")
export const PaperPlaneTiltIcon = make("send--alt")
export const PencilSimpleIcon = make("edit")
export const PlusIcon = make("add")
export const QuestionIcon = make("help")
export const RobotIcon = make("bot")
// No sparkle in Carbon: the agent's actions use the bot.
export const SparkleIcon = make("bot")
export const ScalesIcon = make("scales")
export const SidebarSimpleIcon = make("open-panel--left", "open-panel--filled--left")
export const SignInIcon = make("login")
export const SlidersHorizontalIcon = make("settings--adjust")
export const StarIcon = make("star", "favorite")
export const StopIcon = make("stop--filled")
export const TerminalWindowIcon = make("terminal")
export const TrashIcon = make("trash-can")
export const WarningCircleIcon = make("warning", "warning--filled")
export const WarningIcon = make("warning--alt")
export const WrenchIcon = make("tools")
export const XCircleIcon = make("close--outline")
export const XIcon = make("close")

/**
 * Spinning: Unicron's Spinner, which stops under reduced motion by itself. Here it stands in for an
 * icon beside text that already says what is happening, so it is decorative: no status role of its
 * own, or a screen reader would hear "Loading" on top of the text.
 */
export const CircleNotchIcon: DashboardIcon = ({ className }) => <Spinner className={className} role={undefined} aria-hidden />
export const SpinnerIcon = CircleNotchIcon
