import React, { useEffect, useState, useMemo, useContext } from "react";
import { useHistory, useLocation, useParams } from "react-router-dom";
import { Flex, Text, useToast } from "@chakra-ui/react";
import { ChevronLeftIcon } from "@chakra-ui/icons";
import Button from "../../../components/common/Button";
import UserAPIClient from "../../../APIClients/UserAPIClient";
import TaskAPIClient from "../../../APIClients/TaskAPIClient";
import TaskTemplateAPIClient from "../../../APIClients/TaskTemplateAPIClient";
import PetAPIClient from "../../../APIClients/PetAPIClient";
import { User } from "../../../types/UserTypes";
import UserRoles from "../../../constants/UserConstants";
import UserSelection from "../components/UserSelection";
import AssignTaskScopeModal from "../components/AssignTaskScopeModal";
import { isPastDay } from "../../../utils/taskStatusUtils";
import AuthContext from "../../../contexts/AuthContext";

const AssignTaskPage = (): React.ReactElement => {
  const history = useHistory();
  const { authenticatedUser } = useContext(AuthContext);
  const location = useLocation<{ preselectedUser?: User }>();
  const params = useParams<{ id: string; taskId: string }>();
  const petId = Number(params.id);
  const taskId = Number(params.taskId);
  const toast = useToast();
  const occurrenceDate =
    new URLSearchParams(location.search).get("date") ?? undefined;

  const [users, setUsers] = useState<User[]>([]);
  const [selectedUser, setSelectedUser] = useState<User | null>(
    location.state?.preselectedUser ?? null,
  );
  const [search, setSearch] = useState<string>("");
  const [page, setPage] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [petColorLevel, setPetColorLevel] = useState<number | null>(null);
  const hasColorLevelMismatch =
    selectedUser !== null &&
    petColorLevel !== null &&
    selectedUser.colorLevel < petColorLevel;
  const [isRecurring, setIsRecurring] = useState<boolean>(false);
  const [showScopeModal, setShowScopeModal] = useState<boolean>(false);
  const [previousUserId, setPreviousUserId] = useState<number | null>(null);
  const [previousUserName, setPreviousUserName] = useState<string | null>(null);
  const [taskTemplateName, setTaskTemplateName] = useState<string>("");
  const [petName, setPetName] = useState<string>("");

  const usersPerPage = 10;

  useEffect(() => {
    // fetch users
    const getUsers = async () => {
      try {
        const fetchedUsers = await UserAPIClient.get();
        if (fetchedUsers != null) {
          const nonAdminUsers = fetchedUsers.filter(
            (user) => user.role !== UserRoles.ADMIN,
          );

          const userIdsWithPhotos = Array.from(
            new Set(
              nonAdminUsers
                .filter((user) => user.profilePhoto)
                .map((user) => user.id),
            ),
          );
          let photoUrlsByUserId: Record<number, string> = {};
          if (userIdsWithPhotos.length > 0) {
            try {
              photoUrlsByUserId = await UserAPIClient.getProfilePhotoUrls(
                userIdsWithPhotos,
              );
            } catch {
              // Leave unresolved; ProfilePhoto falls back to the default avatar.
            }
          }

          setUsers(
            nonAdminUsers.map((user) => ({
              ...user,
              profilePhoto: photoUrlsByUserId[user.id],
            })),
          );
        }
      } catch (error) {
        setErrorMessage(`${error}`);
      } finally {
        setLoading(false);
      }
    };

    // fetch pet's color level
    const getPetColorLevel = async () => {
      try {
        const pet = await PetAPIClient.getPet(petId);
        if (pet != null) setPetColorLevel(pet.colorLevel);
      } catch (error) {
        setErrorMessage(`${error}`);
      }
    };

    getUsers();
    getPetColorLevel();
  }, [petId]);

  useEffect(() => {
    const checkRecurring = async () => {
      const recurrence = await TaskAPIClient.getRecurrence(taskId);
      setIsRecurring(recurrence !== null);
    };
    // fetch task/pet/template details needed for interaction logging
    const getTaskContext = async () => {
      try {
        const task = await TaskAPIClient.getTask(taskId);
        const [template, pet] = await Promise.all([
          TaskTemplateAPIClient.getTaskTemplate(task.taskTemplateId),
          PetAPIClient.getPet(task.petId),
        ]);
        setTaskTemplateName(template.name);
        setPetName(pet.name);
        setPreviousUserId(task.userId ?? null);
        if (task.userId) {
          const previousUser = await UserAPIClient.get(task.userId);
          setPreviousUserName(
            `${previousUser.firstName} ${previousUser.lastName}`,
          );
        }
      } catch (error) {
        setErrorMessage(`${error}`);
      }
    };
    checkRecurring();
    getTaskContext();
  }, [taskId]);

  // filters users based on search
  const filteredUsers = useMemo(() => {
    return users.filter((user) =>
      `${user.firstName} ${user.lastName}`
        .toLowerCase()
        .includes(search.toLowerCase()),
    );
  }, [users, search]);

  const pagedUsers = filteredUsers.slice(
    (page - 1) * usersPerPage,
    page * usersPerPage,
  );

  const handleSearch = (value: string) => {
    setSelectedUser(null);
    setSearch(value);
    setPage(1);
  };

  const handleRowClick = (user: User) => {
    setSelectedUser(user);
  };

  const handleClearSelection = () => {
    setSelectedUser(null);
    setSearch("");
  };

  const handleBackClick = () => {
    history.push(`/pet-profile/${petId}`);
  };

  // if user unselected, skips assignment.
  // if user previously selected, now unselected, unassigns.
  // otherwise, if selected
  //    if single and not the same as previous, assigns
  //    if series, and the same as previous, assigns future tasks
  // selectedUser: User | null
  // previousUserId: number | null
  // single: boolean | undefined
  // TODO: reduce complexity
  const performAssign = async (single?: boolean) => {
    const isSingleAssign = single !== false;
    const isAssignmentUnchanged = (selectedUser?.id ?? null) === previousUserId;
    // note: if not single assign, then confirming scope and clicking "save" should perform assignment on future tasks, even if assignment unchanged
    if (isSingleAssign && isAssignmentUnchanged) {
      history.push(`/pet-profile/${petId}`);
      return;
    }
    // task is unassigned or task is assigned
    // TODO: check if self-assignment possible here for admins?
    try {
      if (!authenticatedUser) {
        throw new Error(
          `Missing required data for task assignment:
          authenticatedUser: ${authenticatedUser}`,
        );
      }
      await TaskAPIClient.assignUser(
        taskId,
        selectedUser?.id ?? null,
        {
          previousUserId,
          actorId: authenticatedUser.id,
          targetId: taskId,
          taskTemplateName,
          petName,
          oldUserName: previousUserName ?? null,
          newUserName: selectedUser
            ? `${selectedUser.firstName} ${selectedUser.lastName}`
            : null,
          actorName: `${authenticatedUser.firstName} ${authenticatedUser.lastName}`,
        },
        occurrenceDate,
        single,
      );
      toast({
        title: "Success",
        description: selectedUser
          ? "Task assigned successfully."
          : "Task unassigned successfully.",
        status: "success",
        duration: 3000,
        isClosable: true,
      });
      history.push(`/pet-profile/${petId}`);
    } catch (error) {
      toast({
        title: "Failed to assign task",
        description: `${error}`,
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    }
  };

  const handleSaveClick = async () => {
    if (isRecurring) {
      setShowScopeModal(true);
      return;
    }
    await performAssign();
  };

  const handleScopeConfirm = async (single: boolean) => {
    setShowScopeModal(false);
    await performAssign(single);
  };

  return (
    <Flex flexDirection="column" width="100%" gap="1.5rem" paddingBottom="1rem">
      {/* back to pet profile */}
      <Flex
        align="center"
        gap="0.5rem"
        cursor="pointer"
        onClick={handleBackClick}
        _hover={{ opacity: 0.7 }}
      >
        <ChevronLeftIcon color="gray.600" boxSize="1.25rem" />
        <Text textStyle="body" color="gray.600" m={0}>
          Back to Pet Profile
        </Text>
      </Flex>

      {/* title */}
      <Text textStyle="h2" m={0}>
        Assign a Task
      </Text>

      <UserSelection
        search={search}
        selectedUser={selectedUser}
        pagedUsers={pagedUsers}
        filteredUsers={filteredUsers}
        page={page}
        errorMessage={errorMessage}
        usersPerPage={usersPerPage}
        loading={loading}
        onSearch={handleSearch}
        onRowClick={handleRowClick}
        onPageChange={setPage}
        onClearSelection={handleClearSelection}
        hasColorLevelMismatch={hasColorLevelMismatch}
      />

      {/* save button */}
      <Flex justify="flex-end">
        <Button
          as="button"
          type="button"
          variant="green"
          onClick={handleSaveClick}
        >
          {hasColorLevelMismatch ? "Override" : "Save"}
        </Button>
      </Flex>

      <AssignTaskScopeModal
        open={showScopeModal}
        onCancel={() => setShowScopeModal(false)}
        onConfirm={handleScopeConfirm}
        disableSeries={!!occurrenceDate && isPastDay(occurrenceDate)}
      />
    </Flex>
  );
};

export default AssignTaskPage;
