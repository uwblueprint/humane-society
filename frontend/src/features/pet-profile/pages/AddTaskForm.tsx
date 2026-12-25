import { ChevronLeftIcon, ChevronRightIcon } from "@chakra-ui/icons";
import {
  Box,
  Flex,
  Spacer,
  Text,
  useToast,
  UseToastOptions,
} from "@chakra-ui/react";
import React, { useState, useEffect, useContext, useRef } from "react";
import { useForm } from "react-hook-form";
import { useHistory, useParams, useLocation } from "react-router-dom";
import Button from "../../../components/common/Button";
import PopupModal from "../../../components/common/PopupModal";
import AddTaskTemplateSelection from "../components/add-task-form/TaskTemplateSelection";
import AddTaskForm2 from "../components/add-task-form/AddTaskForm2";
import AddTaskForm3 from "../components/add-task-form/AddTaskForm3";
import { AddTaskFormData } from "../components/add-task-form/AddTaskFormTypes";
import TaskAPIClient from "../../../APIClients/TaskAPIClient";
import TaskTemplateAPIClient from "../../../APIClients/TaskTemplateAPIClient";
import EditTaskScopeModal from "../components/EditTaskScopeModal";
import { User } from "../../../types/UserTypes";
import { MONTH_NAME_TO_NUMBER } from "../../../utils/CommonUtils";
import {
  isPastDay,
  isSameDay,
  isToday,
  startOfLocalDay,
} from "../../../utils/taskStatusUtils";
import { RecurrenceTask } from "../../../types/TaskTypes";
import AuthContext from "../../../contexts/AuthContext";

// TODO: consolidate similar functions as a single helper
const formatDateForLog = (dateStr?: string): string => {
  if (!dateStr) return "indefinite";
  const d = new Date(dateStr);
  return `${String(d.getMonth() + 1).padStart(2, "0")}/${String(
    d.getDate(),
  ).padStart(2, "0")}/${d.getFullYear()}`;
};

interface AddTaskFormProps {
  petId: number;
  petName: string;
  petColorLevel: number;
  isEditMode?: boolean;
}

// A schedule change that drops days also deletes any one-off assignments on
// them. That leaves shifts uncovered, so it is reported as a warning rather
// than folded into a plain green success toast.
const buildScheduleChangeToast = (
  baseTitle: string,
  deletedShadowCount: number,
  todayHasProgress: boolean,
): Pick<UseToastOptions, "title" | "description" | "status" | "duration"> => {
  if (deletedShadowCount <= 0) {
    return { title: baseTitle, status: "success", duration: 3000 };
  }

  const isSingle = deletedShadowCount === 1;
  const todayNote = todayHasProgress
    ? " This may include today's task and the work already logged on it."
    : "";

  return {
    title: `${baseTitle.replace(/!$/, "")} — ${deletedShadowCount} assignment${
      isSingle ? "" : "s"
    } removed`,
    description: isSingle
      ? `1 task that was individually assigned is no longer on the schedule. ${todayNote}`
      : `${deletedShadowCount} tasks that were individually assigned are no longer on the schedule. ${todayNote}`,
    status: "warning",
    duration: 8000,
  };
};

const AddTaskForm = ({
  petId,
  petName,
  petColorLevel,
  isEditMode = false,
}: AddTaskFormProps): React.ReactElement => {
  const history = useHistory();
  const toast = useToast();
  const { authenticatedUser } = useContext(AuthContext);
  const { taskId } = useParams<{ taskId: string }>();
  const location = useLocation();
  const occurrenceDate =
    new URLSearchParams(location.search).get("date") ?? undefined;

  const [currentStep, setCurrentStep] = useState(1);
  const [selectedUser, onSelectUser] = useState<User | null>(null);
  // TODO: rename to previousUserId for consistency
  const [existingUserId, setExistingUserId] = useState<number | null>(null);
  const originalTaskValues = useRef<{
    notes: string;
    scheduledStartTime?: string;
  } | null>(null);
  const [showEditScopeModal, setShowEditScopeModal] = useState(false);
  const [initialRecurrence, setInitialRecurrence] = useState<{
    days: string[];
    cadence: string;
    startKey: string;
    endKey: string;
  } | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showRecurringDeleteModal, setShowRecurringDeleteModal] =
    useState(false);
  const [deleteRecurringOption, setDeleteRecurringOption] = useState<
    "single" | "series"
  >("single");
  const [isDeleting, setIsDeleting] = useState(false);
  const [recurrenceData, setRecurrenceData] = useState<RecurrenceTask | null>(
    null,
  );
  const [originalStartDateKey, setOriginalStartDateKey] = useState<
    string | null
  >(null);
  const [anchorScheduledStartTime, setAnchorScheduledStartTime] = useState<
    string | null
  >(null);
  // Today's occurrence has already been started or completed, so a schedule
  // change that drops today would destroy that record along with it.
  const [todayHasProgress, setTodayHasProgress] = useState(false);

  const today = new Date();
  const { control, setValue, watch, trigger, getValues } =
    useForm<AddTaskFormData>({
      mode: "onChange",
      defaultValues: {
        search: "",
        selectedTemplate: null,

        // page 2
        taskName: "",
        taskCategory: "",
        instructions: "",
        startMonth: today.toLocaleString("default", { month: "long" }),
        startDay: String(today.getDate()),
        startYear: String(today.getFullYear()),
        startMinute: "",
        startHour: "",
        endMinute: "",
        endHour: "",
        isRepeating: false,
        recurringDays: [],
        recurringCadences: "Weekly",
        endDay: "",
        endMonth: "",
        endYear: "",
      },
    });

  useEffect(() => {
    if (!isEditMode || !taskId) return;

    const fetchTaskData = async () => {
      try {
        const task = await TaskAPIClient.getTask(Number(taskId));
        const recurrence = await TaskAPIClient.getRecurrence(Number(taskId));
        setExistingUserId(task.userId ?? null);
        setRecurrenceData(recurrence);
        setAnchorScheduledStartTime(task.scheduledStartTime ?? null);
        originalTaskValues.current = {
          notes: task.notes ?? "",
          scheduledStartTime: task.scheduledStartTime,
        };
        const template = await TaskTemplateAPIClient.getTaskTemplate(
          task.taskTemplateId,
        );

        setValue("selectedTemplate", template);
        setValue("taskName", template.name);
        setValue("taskCategory", template.category);

        const startSource = occurrenceDate ?? task.scheduledStartTime;
        if (startSource) {
          const date = new Date(startSource);
          setValue(
            "startMonth",
            date.toLocaleString("default", { month: "long" }),
          );
          setValue("startDay", String(date.getDate()));
          setValue("startYear", String(date.getFullYear()));
          setValue("startHour", String(date.getHours()).padStart(2, "0"));
          setValue("startMinute", String(date.getMinutes()).padStart(2, "0"));
          setOriginalStartDateKey(
            [
              date.toLocaleString("default", { month: "long" }),
              String(date.getDate()),
              String(date.getFullYear()),
            ].join("|"),
          );
        }

        if (task.scheduledEndTime) {
          const endDate = new Date(task.scheduledEndTime);
          setValue("endHour", String(endDate.getHours()).padStart(2, "0"));
          setValue("endMinute", String(endDate.getMinutes()).padStart(2, "0"));
        }

        if (task.notes) {
          setValue("instructions", task.notes);
        }

        if (recurrence) {
          setValue("isRepeating", true);
          setValue("recurringDays", recurrence.days ?? []);
          setValue("recurringCadences", recurrence.cadence);
          const start = startSource ? new Date(startSource) : null;
          let endKey = "||";
          if (recurrence.endDate) {
            const end = new Date(recurrence.endDate);
            setValue(
              "endMonth",
              end.toLocaleString("default", {
                month: "long",
                timeZone: "UTC",
              }),
            );
            setValue("endDay", String(end.getUTCDate()));
            setValue("endYear", String(end.getUTCFullYear()));
            endKey = [
              end.toLocaleString("default", {
                month: "long",
                timeZone: "UTC",
              }),
              String(end.getUTCDate()),
              String(end.getUTCFullYear()),
            ].join("|");
          }
          setInitialRecurrence({
            days: recurrence.days ?? [],
            cadence: recurrence.cadence,
            startKey: start
              ? [
                  start.toLocaleString("default", { month: "long" }),
                  String(start.getDate()),
                  String(start.getFullYear()),
                ].join("|")
              : "",
            endKey,
          });
        }
      } catch (error) {
        toast({
          title: "Failed to load task",
          description: `${error}`,
          status: "error",
          duration: 4000,
          isClosable: true,
        });
      }
    };
    fetchTaskData();
  }, [isEditMode, occurrenceDate, setValue, taskId, toast]);

  // Fetched separately from the prefill above, which deliberately reads the
  // anchor: this needs the occurrence, where start/end times actually live.
  useEffect(() => {
    if (!isEditMode || !taskId || !occurrenceDate || !isToday(occurrenceDate)) {
      setTodayHasProgress(false);
      return;
    }

    const fetchOccurrenceProgress = async () => {
      try {
        const occurrence = await TaskAPIClient.getTask(
          Number(taskId),
          occurrenceDate,
        );
        setTodayHasProgress(!!occurrence.startTime || !!occurrence.endTime);
      } catch (error) {
        // Only drives an extra warning; the edit itself is unaffected.
        setTodayHasProgress(false);
      }
    };
    fetchOccurrenceProgress();
  }, [isEditMode, occurrenceDate, taskId]);

  const selectedTemplate = watch("selectedTemplate");
  const isRepeating = watch("isRepeating");
  const hasColorLevelMismatch =
    selectedUser !== null && selectedUser.colorLevel < petColorLevel;

  const watchedStartKey = [
    watch("startMonth"),
    watch("startDay"),
    watch("startYear"),
  ].join("|");
  const watchedEndKey = [
    watch("endMonth"),
    watch("endDay"),
    watch("endYear"),
  ].join("|");
  const watchedDays = watch("recurringDays");
  const watchedCadence = watch("recurringCadences");

  const isSeedDateEdit =
    !!occurrenceDate &&
    !!anchorScheduledStartTime &&
    isSameDay(occurrenceDate, anchorScheduledStartTime);

  const watchedStartMonth = watch("startMonth");
  const watchedStartDay = watch("startDay");
  const watchedStartYear = watch("startYear");
  const watchedStartDate =
    watchedStartMonth && watchedStartDay && watchedStartYear
      ? new Date(
          Number(watchedStartYear),
          MONTH_NAME_TO_NUMBER[watchedStartMonth] - 1,
          Number(watchedStartDay),
        )
      : null;
  const startDateBeforeOccurrence =
    !isSeedDateEdit &&
    !!occurrenceDate &&
    !!watchedStartDate &&
    watchedStartDate < startOfLocalDay(occurrenceDate);

  const recurrenceWarnings =
    isEditMode && initialRecurrence
      ? {
          startDate: watchedStartKey !== initialRecurrence.startKey,
          days:
            [...watchedDays].sort().join(",") !==
            [...initialRecurrence.days].sort().join(","),
          cadence: watchedCadence !== initialRecurrence.cadence,
          endDate: watchedEndKey !== initialRecurrence.endKey,
        }
      : undefined;

  const validateStep2Fields = async (): Promise<boolean> => {
    const validateFields: (keyof AddTaskFormData)[] = [
      "instructions",
      "startMonth",
      "startDay",
      "startYear",
      "startHour",
      "startMinute",
      "endHour",
      "endMinute",
      ...(isRepeating
        ? (["recurringDays", "recurringCadences"] as (keyof AddTaskFormData)[])
        : []),
      ...(isRepeating &&
      (getValues("endMonth") || getValues("endDay") || getValues("endYear"))
        ? (["endMonth", "endDay", "endYear"] as (keyof AddTaskFormData)[])
        : []),
    ];
    return trigger(validateFields);
  };

  const handleNextPage1 = async () => {
    const isValid = await trigger("selectedTemplate");
    if (isValid && selectedTemplate) {
      setValue("taskName", selectedTemplate.name);
      setValue("taskCategory", selectedTemplate.category);
      if (!isEditMode) {
        setValue("instructions", selectedTemplate.instructions);
      }
      setCurrentStep(2);
    }
  };

  const handleNextPage2 = async () => {
    const isValid = await validateStep2Fields();
    if (isValid) {
      setCurrentStep(3);
    }
  };

  const handleDeleteClick = () => {
    if (recurrenceData) {
      setDeleteRecurringOption("single");
      setShowRecurringDeleteModal(true);
    } else {
      setShowDeleteConfirm(true);
    }
  };

  const handleDeleteSingle = async () => {
    setIsDeleting(true);
    try {
      if (!authenticatedUser || !selectedTemplate) {
        throw new Error(
          `Missing required data for task deletion:
          authenticatedUser: ${authenticatedUser},
          selectedTemplate: ${selectedTemplate}`,
        );
      }
      await TaskAPIClient.deleteTask(Number(taskId), {
        actorId: authenticatedUser.id,
        targetId: Number(taskId),
        taskTemplateName: selectedTemplate.name,
        petName,
      });
      toast({
        title: "Task deleted!",
        status: "success",
        duration: 3000,
        isClosable: true,
      });
      history.push(`/pet-profile/${petId}`);
    } catch (error) {
      toast({
        title: "Failed to delete task",
        description: `${error}`,
        status: "error",
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setIsDeleting(false);
      setShowDeleteConfirm(false);
    }
  };

  const handleDeleteRecurring = async () => {
    setIsDeleting(true);
    try {
      if (!authenticatedUser || !selectedTemplate) {
        throw new Error(
          `Missing required data for task deletion:
          authenticatedUser: ${authenticatedUser},
          selectedTemplate: ${selectedTemplate}`,
        );
      }
      const scheduledStartTime =
        occurrenceDate ||
        (getValues("startYear") &&
          new Date(
            Number(getValues("startYear")),
            MONTH_NAME_TO_NUMBER[getValues("startMonth")] - 1,
            Number(getValues("startDay")),
          ).toISOString()) ||
        new Date().toISOString();
      const result = await TaskAPIClient.deleteRecurringTask(
        Number(taskId),
        scheduledStartTime,
        deleteRecurringOption === "single",
        {
          actorId: authenticatedUser.id,
          targetId: Number(taskId),
          taskTemplateName: selectedTemplate.name,
          petName,
        },
      );
      const deletedShadowCount = result.deletedShadowCount ?? 0;
      toast({
        ...buildScheduleChangeToast(
          "Task deleted!",
          deletedShadowCount,
          todayHasProgress,
        ),
        isClosable: true,
      });
      history.push(`/pet-profile/${petId}`);
    } catch (error) {
      toast({
        title: "Failed to delete task",
        description: `${error}`,
        status: "error",
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setIsDeleting(false);
      setShowRecurringDeleteModal(false);
    }
  };

  // TODO: split add/edit mode. edit mode has 2 pages, add has 3 pages
  // TODO: clean up if/else branching
  const handleSave = async (single?: boolean) => {
    if (isEditMode) {
      const isValid = await validateStep2Fields();
      if (!isValid) return;
    }
    const {
      selectedTemplate: template,
      instructions,
      startMonth,
      startDay,
      startYear,
      startHour,
      startMinute,
      endHour,
      endMinute,
      recurringDays,
      recurringCadences,
      endMonth,
      endDay,
      endYear,
    } = getValues();

    const scheduledStartTime = new Date(
      Number(startYear),
      MONTH_NAME_TO_NUMBER[startMonth] - 1,
      Number(startDay),
      Number(startHour),
      Number(startMinute),
    ).toISOString();

    // if in Add mode, saves on 3rd page (ie. selectedUser is possibly set)
    // if in Edit mode, saves on 2nd page (ie. selectedUser is never set, must use existingUserId if it exists)
    const userId = isEditMode ? existingUserId : selectedUser?.id ?? null;
    const scheduledEndDate = new Date(
      Number(startYear),
      MONTH_NAME_TO_NUMBER[startMonth] - 1,
      Number(startDay),
      Number(endHour),
      Number(endMinute),
    );
    if (scheduledEndDate <= new Date(scheduledStartTime)) {
      scheduledEndDate.setDate(scheduledEndDate.getDate() + 1);
    }
    const scheduledEndTime = scheduledEndDate.toISOString();

    try {
      if (!authenticatedUser || !template) {
        throw new Error(
          `Missing required data for task deletion:
          authenticatedUser: ${authenticatedUser},
          selectedTemplate: ${template}`,
        );
      }
      let deletedShadowCount = 0;
      if (isEditMode) {
        if (recurrenceData && occurrenceDate) {
          const endDate =
            endMonth && endDay && endYear
              ? new Date(
                  Date.UTC(
                    Number(endYear),
                    MONTH_NAME_TO_NUMBER[endMonth] - 1,
                    Number(endDay),
                  ),
                ).toISOString()
              : null;
          const result = await TaskAPIClient.editRecurringTask(
            Number(taskId),
            occurrenceDate,
            single ?? true,
            {
              userId: userId ?? undefined,
              taskTemplateId: template.id,
              scheduledStartTime,
              scheduledEndTime,
              notes: instructions,
              days: recurringDays,
              cadence: recurringCadences,
              endDate,
            },
          );
          deletedShadowCount = result.deletedShadowCount ?? 0;
          // editing: not a recurrence task
        } else {
          await TaskAPIClient.updateTask(Number(taskId), {
            userId,
            petId,
            taskTemplateId: template.id,
            scheduledStartTime,
            scheduledEndTime,
            notes: instructions,
          });
          const orig = originalTaskValues.current;
          const actorId = authenticatedUser.id;
          const logPatches: Promise<unknown>[] = [];
          // if scheduledStartTime changed in edit
          if (orig && orig.scheduledStartTime !== scheduledStartTime) {
            logPatches.push(
              TaskAPIClient.scheduleTask(Number(taskId), {
                scheduledStartTime,
                actorId,
                targetId: Number(taskId),
                taskTemplateName: template.name,
                petName,
                oldDate: formatDateForLog(orig.scheduledStartTime),
                newDate: formatDateForLog(scheduledStartTime),
              }),
            );
          }
          // if notes are changed in edit
          if (orig && orig.notes !== instructions) {
            logPatches.push(
              TaskAPIClient.updateNotes(Number(taskId), {
                notes: instructions,
                actorId,
                targetId: Number(taskId),
                taskTemplateName: template.name,
                petName,
                oldInstructions: orig.notes,
                newInstructions: instructions,
              }),
            );
          }
          await Promise.all(logPatches);
        }
        // adding task (non-repeating)
      } else if (!isRepeating) {
        await TaskAPIClient.createTask({
          userId,
          petId,
          taskTemplateId: template.id,
          scheduledStartTime,
          scheduledEndTime,
          notes: instructions,
        });
        // adding task (repeating)
      } else {
        let endDate: string | null = null;
        if (endMonth && endDay && endYear) {
          endDate = new Date(
            Date.UTC(
              Number(endYear),
              MONTH_NAME_TO_NUMBER[endMonth] - 1,
              Number(endDay),
            ),
          ).toISOString();
        }
        await TaskAPIClient.createRecurringTask({
          task: {
            userId,
            petId,
            taskTemplateId: template.id,
            scheduledStartTime,
            scheduledEndTime,
            notes: instructions,
          },
          recurrence: {
            days: recurringDays,
            cadence: recurringCadences,
            endDate,
            exclusions: [],
          },
        });
      }

      toast({
        ...buildScheduleChangeToast(
          isEditMode ? "Task updated!" : "Task added!",
          deletedShadowCount,
          todayHasProgress,
        ),
        isClosable: true,
      });
      history.push(`/pet-profile/${petId}`);
    } catch (error) {
      toast({
        title: "Failed to save task",
        description: `${error}`,
        status: "error",
        duration: 4000,
        isClosable: true,
      });
    }
  };

  const handlePreviousPage = async () => {
    setCurrentStep(currentStep - 1);
  };

  const handleSaveClick = async () => {
    const isValid = await validateStep2Fields();
    if (!isValid) return;
    if (recurrenceData && occurrenceDate) {
      setShowEditScopeModal(true);
    } else {
      handleSave();
    }
  };

  return (
    <>
      <Flex
        flexDirection="column"
        width="100%"
        gap="1.5rem"
        paddingBottom="1rem"
      >
        {/* Back Button */}
        <Flex
          align="center"
          gap="0.5rem"
          cursor="pointer"
          onClick={() => history.push(`/pet-profile/${petId}`)}
          _hover={{ opacity: 0.7 }}
        >
          <ChevronLeftIcon color="gray.600" boxSize="1.25rem" />
          <Text textStyle="body" color="gray.600" m={0}>
            Back to Pet Profile
          </Text>
        </Flex>

        <Text textStyle="h2" m={0}>
          {isEditMode ? "Edit a Task" : "Add Task"}
        </Text>

        <Box>
          {currentStep === 1 && (
            <AddTaskTemplateSelection
              petName={petName}
              control={control}
              setValue={setValue}
            />
          )}

          {currentStep === 2 && (
            <AddTaskForm2
              control={control}
              watch={watch}
              getValues={getValues}
              trigger={trigger}
              setValue={setValue}
              isEditMode={isEditMode}
              recurrenceWarnings={recurrenceWarnings}
              originalStartDateKey={originalStartDateKey}
            />
          )}

          {currentStep === 3 && !isEditMode && (
            <AddTaskForm3
              petColorLevel={petColorLevel}
              selectedUser={selectedUser}
              onSelectUser={onSelectUser}
            />
          )}

          <Flex align="stretch" mt="2rem" gap="1rem">
            <Text margin="0" alignSelf="center">
              {currentStep}/{isEditMode ? "2" : "3"}
            </Text>
            <Spacer />
            {currentStep === 1 && isEditMode && (
              <Button
                as="button"
                variant="red"
                size="medium"
                type="button"
                onClick={handleDeleteClick}
              >
                Delete Task
              </Button>
            )}
            {currentStep === 1 && (
              <Button
                as="button"
                variant="gray"
                size="medium"
                rightIcon={<ChevronRightIcon />}
                onClick={handleNextPage1}
                type="button"
                isDisabled={!selectedTemplate}
              >
                Next
              </Button>
            )}
            {currentStep === 2 && (
              <Button
                as="button"
                variant="gray"
                size="medium"
                leftIcon={<ChevronLeftIcon />}
                onClick={handlePreviousPage}
                type="button"
              >
                Previous
              </Button>
            )}
            {currentStep === 2 && !isEditMode && (
              <Button
                as="button"
                variant="gray"
                size="medium"
                rightIcon={<ChevronRightIcon />}
                onClick={handleNextPage2}
                type="button"
              >
                Next
              </Button>
            )}
            {currentStep === 2 && isEditMode && (
              <Button
                as="button"
                variant="green"
                size="medium"
                onClick={handleSaveClick}
                type="button"
              >
                Save
              </Button>
            )}
            {currentStep === 3 && (
              <Button
                as="button"
                variant="gray"
                size="medium"
                leftIcon={<ChevronLeftIcon />}
                onClick={handlePreviousPage}
                type="button"
              >
                Previous
              </Button>
            )}
            {currentStep === 3 && (
              <Button
                as="button"
                variant="green"
                size="medium"
                onClick={() => handleSave()}
                type="button"
              >
                {hasColorLevelMismatch ? "Override" : "Save"}
              </Button>
            )}
          </Flex>
        </Box>
      </Flex>
      <EditTaskScopeModal
        open={showEditScopeModal}
        onCancel={() => setShowEditScopeModal(false)}
        onConfirm={(single) => {
          setShowEditScopeModal(false);
          handleSave(single);
        }}
        disableSingle={
          !!(
            recurrenceWarnings?.days ||
            recurrenceWarnings?.cadence ||
            recurrenceWarnings?.endDate
          )
        }
        disableSeries={!!occurrenceDate && isPastDay(occurrenceDate)}
        startDateBeforeOccurrence={startDateBeforeOccurrence}
        startDateChanged={recurrenceWarnings?.startDate}
        occurrenceDate={occurrenceDate}
        recurrenceChanged={
          !!(
            recurrenceWarnings?.days ||
            recurrenceWarnings?.cadence ||
            recurrenceWarnings?.endDate
          )
        }
        todayHasProgress={todayHasProgress}
      />
      <PopupModal
        open={showDeleteConfirm}
        title="Delete Task?"
        message="Are you sure you want to delete this task? This process cannot be undone."
        primaryButtonText="Delete"
        primaryButtonColor="red"
        onPrimaryClick={handleDeleteSingle}
        secondaryButtonText="Cancel"
        onSecondaryClick={() => setShowDeleteConfirm(false)}
        isPrimaryLoading={isDeleting}
      />

      <PopupModal
        open={showRecurringDeleteModal}
        title="Delete Task?"
        primaryButtonText="Delete"
        primaryButtonColor="red"
        onPrimaryClick={handleDeleteRecurring}
        isPrimaryLoading={isDeleting}
        secondaryButtonText="Cancel"
        onSecondaryClick={() => setShowRecurringDeleteModal(false)}
      >
        <Flex direction="column" gap="0.75rem" width="100%">
          <Flex
            align="center"
            gap="0.75rem"
            cursor="pointer"
            onClick={() => setDeleteRecurringOption("single")}
          >
            <Flex
              boxSize="1.25rem"
              borderRadius="full"
              border="2px solid"
              borderColor={
                deleteRecurringOption === "single" ? "blue.500" : "gray.300"
              }
              alignItems="center"
              justifyContent="center"
              flexShrink={0}
            >
              {deleteRecurringOption === "single" && (
                <Flex boxSize="0.625rem" borderRadius="full" bg="blue.500" />
              )}
            </Flex>
            <Text
              textStyle={{ base: "bodyMobile", md: "body" }}
              color="gray.600"
              m={0}
            >
              This task
            </Text>
          </Flex>

          <Flex
            align="center"
            gap="0.75rem"
            cursor="pointer"
            onClick={() => setDeleteRecurringOption("series")}
          >
            <Flex
              boxSize="1.25rem"
              borderRadius="full"
              border="2px solid"
              borderColor={
                deleteRecurringOption === "series" ? "blue.500" : "gray.300"
              }
              alignItems="center"
              justifyContent="center"
              flexShrink={0}
            >
              {deleteRecurringOption === "series" && (
                <Flex boxSize="0.625rem" borderRadius="full" bg="blue.500" />
              )}
            </Flex>
            <Text
              textStyle={{ base: "bodyMobile", md: "body" }}
              color="gray.600"
              m={0}
            >
              This and following tasks
            </Text>
          </Flex>
        </Flex>
      </PopupModal>
    </>
  );
};

export default AddTaskForm;
