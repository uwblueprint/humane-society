import { CloseIcon } from "@chakra-ui/icons";
import {
  Flex,
  Grid,
  GridItem,
  Icon,
  IconButton,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Spinner,
  Text,
  useToast,
} from "@chakra-ui/react";
import React, { useCallback, useContext, useEffect, useState } from "react";
import { useHistory } from "react-router-dom";
import PetAPIClient from "../../../APIClients/PetAPIClient";
import TaskTemplateAPIClient from "../../../APIClients/TaskTemplateAPIClient";
import UserAPIClient from "../../../APIClients/UserAPIClient";
import ProfilePhoto from "../../../components/common/ProfilePhoto";

import AuthContext from "../../../contexts/AuthContext";
import { AuthenticatedUser } from "../../../types/AuthTypes";
import { Pet } from "../../../types/PetTypes";
import {
  PetTask,
  RecurrenceTask,
  ScheduledTaskDTO,
  Task,
  TaskCategory,
  colorLevelMap,
} from "../../../types/TaskTypes";
import { User } from "../../../types/UserTypes";
import Button from "../../../components/common/Button";
import PopupModal from "../../../components/common/PopupModal";
import StatusLabel from "../../../components/common/StatusLabel";
import UserRoles from "../../../constants/UserConstants";
import {
  isPastDay,
  isToday,
  getTaskDetailedStatus,
} from "../../../utils/taskStatusUtils";

import { ReactComponent as GamesIcon } from "../../../assets/icons/games.svg";
import { ReactComponent as HusbandryIcon } from "../../../assets/icons/husbandry.svg";
import { ReactComponent as MiscIcon } from "../../../assets/icons/misc.svg";
import { ReactComponent as PenTimeIcon } from "../../../assets/icons/pen_time.svg";
import { ReactComponent as TrainingIcon } from "../../../assets/icons/training.svg";
import { ReactComponent as WalkIcon } from "../../../assets/icons/walk.svg";
import { ReactComponent as RoundQuestionMarkIcon } from "../../../assets/icons/round-question-mark.svg";
import { ReactComponent as OutlinedUserProfileIcon } from "../../../assets/icons/outline-user-profile.svg";
import TaskAPIClient from "../../../APIClients/TaskAPIClient";

const taskCategoryIcons: Record<TaskCategory, React.ElementType> = {
  [TaskCategory.WALK]: WalkIcon,
  [TaskCategory.GAMES]: GamesIcon,
  [TaskCategory.PEN_TIME]: PenTimeIcon,
  [TaskCategory.HUSBANDRY]: HusbandryIcon,
  [TaskCategory.TRAINING]: TrainingIcon,
  [TaskCategory.MISC]: MiscIcon,
};

// TODO: technically, seems petData should be loaded upon call, check
const userQualifiesForPet = (
  user: NonNullable<AuthenticatedUser>,
  pet: Pet | null | undefined,
) => {
  if (!pet) return false;
  return user.colorLevel >= pet.colorLevel;
};

interface AssigneeDisplayProps {
  assigneeData: User | null;
  authenticatedUser: NonNullable<AuthenticatedUser>;
  taskData: PetTask | null;
}

const AssigneeDisplay = ({
  assigneeData,
  authenticatedUser,
  taskData,
}: AssigneeDisplayProps): React.ReactElement => {
  const status = getTaskDetailedStatus(taskData, authenticatedUser);
  const isSelf = authenticatedUser.id === assigneeData?.id;
  const isVolunteerOrStaff =
    authenticatedUser.role === UserRoles.VOLUNTEER ||
    authenticatedUser.role === UserRoles.STAFF;

  const showStatusLabel =
    status &&
    (status !== "Assigned" ||
      (isVolunteerOrStaff && isSelf && !isToday(taskData?.scheduledStartTime)));

  const hideAssigneeDetails = isVolunteerOrStaff && !isSelf;

  let displayName = "Unassigned";

  if (hideAssigneeDetails && assigneeData) {
    displayName = "";
  } else if (assigneeData) {
    displayName = isSelf
      ? "Me"
      : `${assigneeData.firstName} ${assigneeData.lastName}`;
  }

  return (
    <Flex align="center" gap="1rem" justifyContent="space-between">
      <Flex align="center" gap="1rem">
        {(() => {
          if (!assigneeData) {
            return (
              <Flex
                boxSize="2.25rem"
                borderRadius="full"
                border="1px solid"
                borderColor="gray.300"
                alignItems="center"
                justifyContent="center"
                bg="gray.700"
              >
                <Icon as={RoundQuestionMarkIcon} boxSize="1.25rem" />
              </Flex>
            );
          }
          if (hideAssigneeDetails) {
            return <Icon as={OutlinedUserProfileIcon} boxSize="2.25rem" />;
          }
          return (
            <ProfilePhoto
              image={assigneeData.profilePhoto}
              color={colorLevelMap[assigneeData.colorLevel]}
              size="small"
              type="user"
              showColorBorder={!isVolunteerOrStaff}
            />
          );
        })()}
        {displayName && (
          <Text textStyle="body" margin="0">
            {displayName}
          </Text>
        )}
      </Flex>
      {showStatusLabel && <StatusLabel status={status} />}
    </Flex>
  );
};

interface TaskDetailsModalProps {
  taskId: number;
  isOpen: boolean;
  onClose: () => void;
  instanceDate?: string;
  onTaskCompleted: () => void;
  onTaskUpdated?: () => void;
}

const TaskDetailsModal = ({
  taskId,
  isOpen,
  onClose,
  instanceDate,
  onTaskCompleted,
  onTaskUpdated,
}: TaskDetailsModalProps): React.ReactElement => {
  const { authenticatedUser: contextUser } = useContext(AuthContext);
  const authenticatedUser = contextUser as NonNullable<AuthenticatedUser>;
  const toast = useToast();
  const history = useHistory();

  const [loading, setLoading] = useState(true);
  const [taskData, setTaskData] = useState<PetTask | null>(null);
  const [templateData, setTemplateData] = useState<Task | null>(null);
  const [petData, setPetData] = useState<Pet | null>(null);
  const [assigneeData, setAssigneeData] = useState<User | null>(null);
  const [recurrenceData, setRecurrenceData] = useState<RecurrenceTask | null>(
    null,
  );
  const [userTasks, setUserTasks] = useState<ScheduledTaskDTO[]>([]);
  const [petTasks, setPetTasks] = useState<ScheduledTaskDTO[]>([]);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isAssigning, setIsAssigning] = useState(false);

  const status = getTaskDetailedStatus(taskData, authenticatedUser);

  const isAdminOrBehaviourist =
    authenticatedUser.role === UserRoles.ADMIN ||
    authenticatedUser.role === UserRoles.BEHAVIOURIST;

  const isVolunteerOrStaff =
    authenticatedUser.role === UserRoles.VOLUNTEER ||
    authenticatedUser.role === UserRoles.STAFF;

  const isPetOccupied = petTasks.some(
    (t) =>
      t.startTime &&
      !t.endTime &&
      t.id !== taskId &&
      isToday(t.scheduledStartTime),
  );

  const hasInProgressTask = userTasks.some(
    (t) => t.startTime && !t.endTime && !isPastDay(t.scheduledStartTime),
  );

  const hasCompletedAllAssignedTasks = userTasks.every(
    (t) => !isToday(t.scheduledStartTime) || !!t.endTime,
  );

  const handleCompleteTask = async () => {
    // TODO: remove guard after explicit modal loading failure state added
    if (!templateData || !petData) {
      throw new Error(
        `Cannot start task ${taskId}: missing required task details ` +
          `(templateData: ${templateData ? "loaded" : "missing"}, ` +
          `petData: ${petData ? "loaded" : "missing"}).`,
      );
    }
    try {
      await TaskAPIClient.endTask(taskId, {
        endTime: new Date().toISOString(),
        actorId: authenticatedUser.id,
        targetId: taskId,
        taskTemplateName: templateData.name,
        petName: petData.name,
        actorName: `${authenticatedUser.firstName} ${authenticatedUser.lastName}`,
      });
      toast({
        title: "Task completed",
        status: "success",
        duration: 3000,
        isClosable: true,
      });
      onTaskCompleted();
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error("Failed to complete task:", e);
      toast({
        title: "Error",
        description: "Failed to complete task. Please reload and try again.",
        status: "error",
        duration: 5000,
        isClosable: true,
      });
    }
  };
  const fetchData = useCallback(
    async (showLoading = true) => {
      if (showLoading) setLoading(true);
      try {
        const tTask = await TaskAPIClient.getTask(taskId, instanceDate);
        setTaskData(tTask);

        const [tTemplate, tPet, tRecurrence] = await Promise.all([
          TaskTemplateAPIClient.getTaskTemplate(tTask.taskTemplateId),
          PetAPIClient.getPet(tTask.petId),
          TaskAPIClient.getRecurrence(taskId),
        ]);

        setTemplateData(tTemplate);
        setRecurrenceData(tRecurrence);

        if (tPet.photo) {
          try {
            const petPhotoUrl = await PetAPIClient.getProfilePhotoUrl(tPet.id);
            setPetData({ ...tPet, photo: petPhotoUrl });
          } catch {
            setPetData({ ...tPet, photo: undefined });
          }
        } else {
          setPetData(tPet);
        }

        if (tTask.userId) {
          const tAssignee = await UserAPIClient.get(tTask.userId);
          if (tAssignee.profilePhoto) {
            try {
              const assigneePhotoUrl = await UserAPIClient.getProfilePhotoUrl(
                tAssignee.id,
              );
              setAssigneeData({ ...tAssignee, profilePhoto: assigneePhotoUrl });
            } catch {
              setAssigneeData({ ...tAssignee, profilePhoto: undefined });
            }
          } else {
            setAssigneeData(tAssignee);
          }
        } else {
          setAssigneeData(null);
        }

        if (
          authenticatedUser.role === UserRoles.VOLUNTEER ||
          authenticatedUser.role === UserRoles.STAFF
        ) {
          const today = new Date();
          const todayString = [
            today.getFullYear(),
            String(today.getMonth() + 1).padStart(2, "0"),
            String(today.getDate()).padStart(2, "0"),
          ].join("-");
          const [uTasks, pTasks] = await Promise.all([
            TaskAPIClient.getTasksByDate(todayString, authenticatedUser.id),
            TaskAPIClient.getPetTasksByDate(tTask.petId, todayString),
          ]);
          setUserTasks(uTasks);
          setPetTasks(pTasks);
        }
      } catch (error) {
        toast({
          title: "Error",
          description:
            "Failed to fetch task details. Please reload and try again.",
          status: "error",
          duration: 5000,
          isClosable: true,
        });
      } finally {
        if (showLoading) setLoading(false);
      }
    },
    [taskId, toast, authenticatedUser, instanceDate],
  );

  useEffect(() => {
    if (!isOpen) return;
    fetchData();
  }, [isOpen, fetchData]);

  const handleSelfAssignConfirm = async () => {
    // TODO: remove guard after explicit modal loading failure state added
    if (!templateData || !petData) {
      throw new Error(
        `Cannot start task ${taskId}: missing required task details ` +
          `(templateData: ${templateData ? "loaded" : "missing"}, ` +
          `petData: ${petData ? "loaded" : "missing"}).`,
      );
    }
    setIsAssigning(true);
    try {
      const actorName = `${authenticatedUser.firstName} ${authenticatedUser.lastName}`;
      const previousUser = taskData?.userId
        ? await UserAPIClient.get(taskData.userId)
        : null;
      const previousUserName = previousUser
        ? `${previousUser.firstName} ${previousUser.lastName}`
        : null;
      await TaskAPIClient.assignUser(
        taskId,
        authenticatedUser.id,
        {
          previousUserId: taskData?.userId ?? null,
          actorId: authenticatedUser.id,
          targetId: taskId,
          taskTemplateName: templateData.name,
          petName: petData.name,
          oldUserName: previousUserName,
          newUserName: actorName,
          actorName,
        },
        instanceDate,
        true,
      );
      toast({
        title: "Success",
        description: "Task assigned successfully.",
        status: "success",
        duration: 3000,
        isClosable: true,
      });
      await fetchData(false); // silent refresh so the modal reflects the new assigned state
      onTaskUpdated?.(); // refresh the parent task table so the row reflects the assignment
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error("Failed to assign task:", error);
      toast({
        title: "Error",
        description: "Failed to assign task. Please reload and try again.",
        status: "error",
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setIsConfirmOpen(false);
      setIsAssigning(false);
    }
  };

  if (loading) {
    return (
      <Modal isOpen={isOpen} onClose={onClose}>
        <ModalOverlay />
        <ModalContent p="4">
          <Flex justify="center" align="center" minH="200px">
            <Spinner size="xl" color="blue.500" />
          </Flex>
        </ModalContent>
      </Modal>
    );
  }

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return "-";
    return new Date(dateStr).toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  const formatTime = (dateStr?: string) => {
    if (!dateStr) return "-";
    return new Date(dateStr).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    });
  };

  const getRecurrenceDisplay = () => {
    if (!recurrenceData) return "One-time";
    if (recurrenceData.days && recurrenceData.days.length > 0) {
      return `Every ${recurrenceData.days.join(", ")}`;
    }
    return "Recurring";
  };

  const handleStart = async () => {
    try {
      // TODO: remove guard after explicit modal loading failure state added
      if (!templateData || !petData) {
        throw new Error(
          `Cannot start task ${taskId}: missing required task details ` +
            `(templateData: ${templateData ? "loaded" : "missing"}, ` +
            `petData: ${petData ? "loaded" : "missing"}).`,
        );
      }
      await TaskAPIClient.startTask(
        taskId,
        {
          startTime: new Date().toISOString(),
          actorId: authenticatedUser.id,
          targetId: taskId,
          taskTemplateName: templateData.name,
          petName: petData.name,
          actorName: `${authenticatedUser.firstName} ${authenticatedUser.lastName}`,
        },
        instanceDate,
      );
      await fetchData(false);
      onTaskUpdated?.();
      toast({
        title: "Task started",
        status: "success",
        duration: 3000,
        isClosable: true,
      });
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error("Failed to start task:", e);
      toast({
        title: "Error",
        description: "Failed to start task. Please reload and try again.",
        status: "error",
        duration: 5000,
        isClosable: true,
      });
    }
  };

  const handleRestart = async () => {
    try {
      // TODO: remove guard after explicit modal loading failure state added
      if (!templateData || !petData) {
        throw new Error(
          `Cannot start task ${taskId}: missing required task details ` +
            `(templateData: ${templateData ? "loaded" : "missing"}, ` +
            `petData: ${petData ? "loaded" : "missing"}).`,
        );
      }
      await TaskAPIClient.startTask(
        taskId,
        {
          startTime: new Date().toISOString(),
          actorId: authenticatedUser.id,
          targetId: taskId,
          taskTemplateName: templateData.name,
          petName: petData.name,
          actorName: `${authenticatedUser.firstName} ${authenticatedUser.lastName}`,
          isRestart: true,
        },
        instanceDate,
      );
      await fetchData(false);
      onTaskUpdated?.();
      toast({
        title: "Task restarted",
        status: "success",
        duration: 3000,
        isClosable: true,
      });
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error("Failed to start task:", e);
      toast({
        title: "Error",
        description: "Failed to restart task. Please reload and try again.",
        status: "error",
        duration: 5000,
        isClosable: true,
      });
    }
  };

  const renderActions = () => {
    if (isAdminOrBehaviourist) {
      return (
        <Flex direction="column" gap="1rem" width="100%">
          {status === null && (
            <Button
              variant="dark-blue"
              size="medium"
              width="100%"
              onClick={() => {
                onClose();
                history.push(
                  `/pet-profile/${taskData?.petId}/assign-task/${taskId}${
                    instanceDate ? `?date=${instanceDate}` : ""
                  }`,
                );
              }}
            >
              Assign
            </Button>
          )}
          {status === "Assigned" && (
            <Button
              variant="dark-blue"
              size="medium"
              width="100%"
              onClick={() => {
                onClose();
                history.push(
                  `/pet-profile/${taskData?.petId}/assign-task/${taskId}${
                    instanceDate ? `?date=${instanceDate}` : ""
                  }`,
                  { preselectedUser: assigneeData },
                );
              }}
            >
              Reassign
            </Button>
          )}
          {status === "In-Progress" && ( // Occupied status should not be possible for admins / animal behaviourists
            <Button
              variant="dark-blue"
              size="medium"
              width="100%"
              onClick={handleCompleteTask}
            >
              Complete Task
            </Button>
          )}
          <Button
            variant="blue-outline"
            size="medium"
            width="100%"
            onClick={() => {
              onClose();
              history.push(
                `/pet-profile/${taskData?.petId}/edit-task/${taskId}${
                  instanceDate ? `?date=${instanceDate}` : ""
                }`,
              );
            }}
          >
            Edit Task
          </Button>
        </Flex>
      );
    }

    if (isVolunteerOrStaff) {
      // Volunteer and Staff Task Actions
      return (
        <Flex direction="column" gap="1rem" width="100%">
          {status === null && (
            <Button
              variant="dark-blue"
              size="medium"
              width="100%"
              onClick={() => setIsConfirmOpen(true)}
              disabled={
                !!isPastDay(taskData?.scheduledStartTime) ||
                !userQualifiesForPet(authenticatedUser, petData) ||
                !hasCompletedAllAssignedTasks
              }
            >
              Assign to Me
            </Button>
          )}
          {status === "Assigned" && isToday(taskData?.scheduledStartTime) && (
            <Button
              variant="dark-blue"
              size="medium"
              width="100%"
              disabled={isPetOccupied || hasInProgressTask}
              onClick={handleStart}
            >
              Start
            </Button>
          )}
          {status === "In-Progress" && (
            <Flex gap="1rem">
              <Button
                variant="blue-outline"
                size="medium"
                width="100%"
                onClick={handleRestart}
              >
                Restart
              </Button>
              <Button
                variant="dark-blue"
                size="medium"
                width="100%"
                onClick={handleCompleteTask}
              >
                Complete Task
              </Button>
            </Flex>
          )}
        </Flex>
      );
    }

    return null;
  };

  const actions = renderActions();

  return (
    <>
      <Modal isOpen={isOpen} onClose={onClose}>
        <ModalOverlay />
        <ModalContent
          bg="gray.50"
          maxHeight="min(831px, calc(100vh - 8rem))"
          display="flex"
          flexDirection="column"
          overflow="hidden"
        >
          <ModalHeader
            paddingBlock="2rem"
            paddingInline="2.5rem"
            flexShrink={0}
          >
            <Flex align="center" justify="space-between">
              <Flex align="center" gap="1rem">
                {templateData && (
                  <Icon
                    as={taskCategoryIcons[templateData.category]}
                    boxSize="1.75rem"
                  />
                )}
                <Text m={0} textStyle="h2Mobile" color="gray.700">
                  {templateData?.name || "Task Details"}
                </Text>
              </Flex>
              <IconButton
                icon={<CloseIcon boxSize={4} />}
                variant="ghost"
                size="sm"
                onClick={onClose}
                aria-label="Close modal"
              />
            </Flex>
          </ModalHeader>

          <ModalBody
            flex="1"
            display="flex"
            flexDirection="column"
            gap="2rem"
            paddingTop="0"
            paddingBottom="1rem"
            paddingInline="2.5rem"
            overflowY="auto"
          >
            {/* Task For Section */}
            <Flex flexDirection="column" gap="1rem">
              <Text textStyle="h3" fontWeight="600" m={0}>
                Task for
              </Text>
              <Flex align="center" gap="1rem">
                <ProfilePhoto
                  image={petData?.photo}
                  color={
                    petData ? colorLevelMap[petData.colorLevel] : undefined
                  }
                  size="small"
                  type="pet"
                  showColorBorder
                />
                <Text textStyle="body" m={0}>
                  {petData?.name}
                </Text>
              </Flex>
            </Flex>
            {/* Task Instructions Section */}
            <Flex flexDirection="column" gap="1rem">
              <Text textStyle="h3" fontWeight="600" m={0}>
                Task Instructions
              </Text>
              <Text color="gray.700" marginBottom="0" textStyle="body">
                {templateData?.instructions || "No instructions to display."}
              </Text>
            </Flex>
            {/* Schedule Section */}
            <Grid templateColumns="repeat(2, 1fr)" rowGap="2rem">
              <GridItem>
                <Flex flexDirection="column" gap="1rem">
                  <Text textStyle="h3" fontWeight="600" m={0}>
                    Start Date
                  </Text>
                  <Text textStyle="body" margin="0">
                    {formatDate(taskData?.scheduledStartTime)}
                  </Text>
                </Flex>
              </GridItem>
              <GridItem>
                <Flex flexDirection="column" gap="1rem">
                  <Text textStyle="h3" fontWeight="600" m={0}>
                    End Date
                  </Text>
                  <Text textStyle="body" margin="0">
                    {formatDate(recurrenceData?.endDate)}
                  </Text>
                </Flex>
              </GridItem>
              <GridItem>
                <Flex flexDirection="column" gap="1rem">
                  <Text textStyle="h3" fontWeight="600" m={0}>
                    Time Start
                  </Text>
                  <Text textStyle="body" margin="0">
                    {formatTime(taskData?.scheduledStartTime)}
                  </Text>
                </Flex>
              </GridItem>
              <GridItem>
                <Flex flexDirection="column" gap="1rem">
                  <Text textStyle="h3" fontWeight="600" m={0}>
                    Time End
                  </Text>
                  <Text textStyle="body" margin="0">
                    {formatTime(taskData?.endTime)}
                  </Text>
                </Flex>
              </GridItem>
              {recurrenceData && (
                <>
                  <GridItem>
                    <Flex flexDirection="column" gap="1rem">
                      <Text textStyle="h3" fontWeight="600" m={0}>
                        Recurrence
                      </Text>
                      <Text textStyle="body" margin="0">
                        {getRecurrenceDisplay()}
                      </Text>
                    </Flex>
                  </GridItem>
                  <GridItem>
                    <Flex flexDirection="column" gap="1rem">
                      <Text textStyle="h3" fontWeight="600" m={0}>
                        Cadence
                      </Text>
                      <Text textStyle="body" margin="0">
                        {recurrenceData.cadence || "-"}
                      </Text>
                    </Flex>
                  </GridItem>
                </>
              )}
            </Grid>
          </ModalBody>

          <ModalFooter
            paddingInline="2.5rem"
            paddingBottom="2.5rem"
            paddingTop="1rem"
            flexShrink={0}
            bg="gray.50"
            borderTop="1px solid"
            borderColor="gray.200"
            flexDirection="column"
            gap="1rem"
            alignItems="stretch"
          >
            {/* Assigned To Section */}

            <Flex flexDirection="column" gap="1rem">
              <Text textStyle="h3" fontWeight="600" m={0}>
                Assigned to
              </Text>
              <AssigneeDisplay
                assigneeData={assigneeData}
                authenticatedUser={authenticatedUser}
                taskData={taskData}
              />
            </Flex>
            {actions}
          </ModalFooter>
        </ModalContent>
      </Modal>

      <PopupModal
        open={isConfirmOpen}
        zIndex={1500}
        title="Confirmation"
        message="Are you sure you want to assign yourself this task? This process can not be undone."
        primaryButtonText="Assign to Me"
        onPrimaryClick={handleSelfAssignConfirm}
        isPrimaryLoading={isAssigning}
        secondaryButtonText="Cancel"
        onSecondaryClick={() => setIsConfirmOpen(false)}
      />
    </>
  );
};

export default TaskDetailsModal;
